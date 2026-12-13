using System.Data;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Services;

/// <summary>
/// Implements Component 2 (Learning Outcomes &amp; Assessment) business logic, role/ownership validation,
/// and defensive execution of Milestone 2 stored procedures and functions.
/// </summary>
public sealed class OutcomeService(ISqlExecutor sqlExecutor)
{
    private static readonly string[] AllowedCoverageLevels = ["Introduced", "Reinforced", "Mastered"];
    private static readonly string[] AllowedReviewStatuses = ["Approved", "Rejected"];
    private static readonly string[] AllowedMappingFilterStatuses = ["Pending", "Approved", "Rejected"];

    /// <summary>
    /// Lists distinct courses taught by the specified instructor across course offerings.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<CourseSummaryDto>>> GetMyCoursesAsync(
        int instructorId,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT DISTINCT c.CourseCode, c.Title, c.Description, c.CreditHours, c.Level
            FROM dbo.Course c
            JOIN dbo.Course_Offering co ON co.CourseCode = c.CourseCode
            WHERE co.InstructorID = @InstructorID
            ORDER BY c.CourseCode
            """,
            [new SqlParameter("@InstructorID", instructorId)],
            cancellationToken: cancellationToken);

        var courses = rows.Select(r => new CourseSummaryDto(
            GetString(r, "CourseCode"),
            GetString(r, "Title"),
            GetNullableString(r, "Description"),
            Convert.ToInt32(r["CreditHours"]),
            GetNullableString(r, "Level"))).ToList();

        return OutcomeResult<IReadOnlyList<CourseSummaryDto>>.Ok(courses);
    }

    /// <summary>
    /// Lists ILOs of a course using dbo.ViewCourseILOs, enforcing instructor course ownership when caller is not a reviewer.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<CourseIloDto>>> GetCourseIlosAsync(
        string courseCode,
        int callerMemberId,
        bool isReviewer,
        CancellationToken cancellationToken = default)
    {
        var code = courseCode.Trim();
        if (string.IsNullOrEmpty(code))
        {
            return OutcomeResult<IReadOnlyList<CourseIloDto>>.BadRequest(
                "Invalid course code.",
                "CourseCode is required.",
                "Provide a valid course code and try again.");
        }

        var accessError = await EnsureCourseAccessAsync<IReadOnlyList<CourseIloDto>>(
            code, callerMemberId, isReviewer, cancellationToken);
        if (accessError is not null)
        {
            return accessError;
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT ILOCode, Statement, CognitiveLevel FROM dbo.ViewCourseILOs(@CourseCode) ORDER BY ILOCode",
            [new SqlParameter("@CourseCode", code)],
            cancellationToken: cancellationToken);

        var ilos = rows.Select(r => new CourseIloDto(
            GetString(r, "ILOCode"),
            GetString(r, "Statement"),
            GetNullableString(r, "CognitiveLevel"))).ToList();

        return OutcomeResult<IReadOnlyList<CourseIloDto>>.Ok(ilos);
    }

    /// <summary>
    /// Adds a new ILO to a course taught by the signed-in instructor via dbo.AddILO.
    /// </summary>
    public async Task<OutcomeResult<CourseIloDto>> AddIloAsync(
        string courseCode,
        int instructorId,
        AddIloRequest request,
        CancellationToken cancellationToken = default)
    {
        var code = courseCode.Trim();
        var iloCode = request.ILOCode.Trim();
        var statement = request.Statement.Trim();
        var cognitiveLevel = TrimToNull(request.CognitiveLevel);

        if (string.IsNullOrEmpty(code) || string.IsNullOrEmpty(iloCode) || string.IsNullOrEmpty(statement))
        {
            return OutcomeResult<CourseIloDto>.BadRequest(
                "Adding ILO failed.",
                "CourseCode, ILOCode, and Statement must not be empty.",
                "Provide a non-empty ILO code and statement, then try again.");
        }

        var ownershipError = await EnsureCourseOwnedByInstructorAsync<CourseIloDto>(
            code, instructorId, cancellationToken);
        if (ownershipError is not null)
        {
            return ownershipError;
        }

        if (await IloExistsAsync(code, iloCode, cancellationToken))
        {
            return OutcomeResult<CourseIloDto>.Conflict(
                "Adding ILO failed.",
                $"ILO '{iloCode}' already exists for course '{code}'.",
                "Choose a different ILO code or update the existing ILO.");
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AddILO",
            [
                new SqlParameter("@CourseCode", code),
                new SqlParameter("@ILOCode", iloCode),
                new SqlParameter("@Statement", statement),
                new SqlParameter("@CognitiveLevel", ToDbNull(cognitiveLevel))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (!IsExpectedSuccess(result, "ILO added."))
        {
            return OutcomeResult<CourseIloDto>.BadRequest(
                "Adding ILO failed.",
                ExtractProcedureFailureReason(result, "The ILO could not be added."),
                "Verify the course code and ILO details, then try again.");
        }

        return OutcomeResult<CourseIloDto>.Created(new CourseIloDto(iloCode, statement, cognitiveLevel));
    }

    /// <summary>
    /// Updates an existing ILO on a course taught by the signed-in instructor via dbo.UpdateILO.
    /// </summary>
    public async Task<OutcomeResult<CourseIloDto>> UpdateIloAsync(
        string courseCode,
        string iloCode,
        int instructorId,
        UpdateIloRequest request,
        CancellationToken cancellationToken = default)
    {
        var code = courseCode.Trim();
        var targetIloCode = iloCode.Trim();
        var statement = TrimToNull(request.Statement);
        var cognitiveLevel = TrimToNull(request.CognitiveLevel);

        if (string.IsNullOrEmpty(code) || string.IsNullOrEmpty(targetIloCode))
        {
            return OutcomeResult<CourseIloDto>.BadRequest(
                "Updating ILO failed.",
                "CourseCode and ILOCode are required.",
                "Select an existing course and ILO, then try again.");
        }

        if (statement is null && cognitiveLevel is null)
        {
            return OutcomeResult<CourseIloDto>.BadRequest(
                "Updating ILO failed.",
                "At least one field (Statement or CognitiveLevel) must be provided.",
                "Provide a new statement and/or cognitive level before saving.");
        }

        var ownershipError = await EnsureCourseOwnedByInstructorAsync<CourseIloDto>(
            code, instructorId, cancellationToken);
        if (ownershipError is not null)
        {
            return ownershipError;
        }

        if (!await IloExistsAsync(code, targetIloCode, cancellationToken))
        {
            return OutcomeResult<CourseIloDto>.NotFound(
                "ILO not found.",
                $"ILO '{targetIloCode}' does not exist for course '{code}'.",
                "Verify the course code and ILO code and try again.");
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.UpdateILO",
            [
                new SqlParameter("@CourseCode", code),
                new SqlParameter("@ILOCode", targetIloCode),
                new SqlParameter("@Statement", ToDbNull(statement)),
                new SqlParameter("@CognitiveLevel", ToDbNull(cognitiveLevel))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (!IsExpectedSuccess(result, "ILO updated."))
        {
            return OutcomeResult<CourseIloDto>.BadRequest(
                "Updating ILO failed.",
                ExtractProcedureFailureReason(result, "The ILO could not be updated."),
                "Verify the ILO details and try again.");
        }

        var updatedRows = await sqlExecutor.QueryAsync(
            "SELECT ILOCode, Statement, CognitiveLevel FROM dbo.ViewCourseILOs(@CourseCode) WHERE ILOCode = @ILOCode",
            [
                new SqlParameter("@CourseCode", code),
                new SqlParameter("@ILOCode", targetIloCode)
            ],
            cancellationToken: cancellationToken);

        var updated = updatedRows.Count > 0
            ? new CourseIloDto(
                GetString(updatedRows[0], "ILOCode"),
                GetString(updatedRows[0], "Statement"),
                GetNullableString(updatedRows[0], "CognitiveLevel"))
            : new CourseIloDto(targetIloCode, statement ?? string.Empty, cognitiveLevel);

        return OutcomeResult<CourseIloDto>.Ok(updated);
    }

    /// <summary>
    /// Lists all Program Learning Outcomes (PLOs) defined for a program.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<PloDto>>> GetProgramPlosAsync(
        int programId,
        CancellationToken cancellationToken = default)
    {
        var programError = await EnsureProgramExistsAsync<IReadOnlyList<PloDto>>(programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT ProgramID, PLOCode, Statement, Category
            FROM dbo.PLO
            WHERE ProgramID = @ProgramID
            ORDER BY PLOCode
            """,
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);

        var plos = rows.Select(r => new PloDto(
            Convert.ToInt32(r["ProgramID"]),
            GetString(r, "PLOCode"),
            GetString(r, "Statement"),
            GetNullableString(r, "Category"))).ToList();

        return OutcomeResult<IReadOnlyList<PloDto>>.Ok(plos);
    }

    /// <summary>
    /// Lists outcome mappings including MappingID. Instructors without reviewer role only see mappings for courses they teach.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<OutcomeMappingDto>>> GetMappingsAsync(
        int? programId,
        string? courseCode,
        string? status,
        int callerMemberId,
        bool isReviewer,
        CancellationToken cancellationToken = default)
    {
        string? canonicalStatus = null;
        if (!string.IsNullOrWhiteSpace(status))
        {
            canonicalStatus = MatchAllowedValue(status, AllowedMappingFilterStatuses);
            if (canonicalStatus is null)
            {
                return OutcomeResult<IReadOnlyList<OutcomeMappingDto>>.BadRequest(
                    "Invalid mapping status filter.",
                    $"'{status.Trim()}' is not a valid mapping status.",
                    "Use Pending, Approved, or Rejected, or omit the status filter.");
            }
        }

        var filters = new List<string>();
        var parameters = new List<SqlParameter>();

        if (programId.HasValue)
        {
            filters.Add("om.ProgramID = @ProgramID");
            parameters.Add(new SqlParameter("@ProgramID", programId.Value));
        }

        if (!string.IsNullOrWhiteSpace(courseCode))
        {
            filters.Add("om.CourseCode = @CourseCode");
            parameters.Add(new SqlParameter("@CourseCode", courseCode.Trim()));
        }

        if (canonicalStatus is not null)
        {
            filters.Add("om.MappingStatus = @MappingStatus");
            parameters.Add(new SqlParameter("@MappingStatus", canonicalStatus));
        }

        if (!isReviewer)
        {
            filters.Add(
                "EXISTS (SELECT 1 FROM dbo.Course_Offering co WHERE co.CourseCode = om.CourseCode AND co.InstructorID = @InstructorID)");
            parameters.Add(new SqlParameter("@InstructorID", callerMemberId));
        }

        var whereClause = filters.Count == 0 ? string.Empty : "WHERE " + string.Join(" AND ", filters);

        var rows = await sqlExecutor.QueryAsync(
            $"""
            SELECT om.MappingID,
                   om.ProgramID,
                   pr.Name AS ProgramName,
                   om.PLOCode,
                   p.Statement AS PLOStatement,
                   om.CourseCode,
                   c.Title AS CourseTitle,
                   om.ILOCode,
                   i.Statement AS ILOStatement,
                   om.CoverageLevel,
                   om.IsAssessmentPoint,
                   om.MappingStatus
            FROM dbo.Outcome_Mapping om
            JOIN dbo.Program pr ON pr.ProgramID = om.ProgramID
            JOIN dbo.PLO p ON p.ProgramID = om.ProgramID AND p.PLOCode = om.PLOCode
            JOIN dbo.Course c ON c.CourseCode = om.CourseCode
            JOIN dbo.ILO i ON i.CourseCode = om.CourseCode AND i.ILOCode = om.ILOCode
            {whereClause}
            ORDER BY om.MappingStatus, om.ProgramID, om.PLOCode, om.CourseCode, om.ILOCode
            """,
            parameters,
            cancellationToken: cancellationToken);

        var mappings = rows.Select(MapOutcomeMappingRow).ToList();
        return OutcomeResult<IReadOnlyList<OutcomeMappingDto>>.Ok(mappings);
    }

    /// <summary>
    /// Maps a course ILO to a program PLO via dbo.MapILOToPLO, resolving MappingID defensively.
    /// </summary>
    public async Task<OutcomeResult<OutcomeMappingDto>> MapIloToPloAsync(
        int instructorId,
        MapIloToPloRequest request,
        CancellationToken cancellationToken = default)
    {
        var courseCode = request.CourseCode.Trim();
        var iloCode = request.ILOCode.Trim();
        var ploCode = request.PLOCode.Trim();
        var coverageLevel = MatchAllowedValue(request.CoverageLevel, AllowedCoverageLevels);

        if (string.IsNullOrEmpty(courseCode) || string.IsNullOrEmpty(iloCode) || string.IsNullOrEmpty(ploCode))
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Outcome mapping failed.",
                "CourseCode, ILOCode, and PLOCode are required.",
                "Provide valid course, ILO, and PLO identifiers and try again.");
        }

        if (coverageLevel is null)
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Outcome mapping failed.",
                $"'{request.CoverageLevel.Trim()}' is not a valid coverage level.",
                "Choose Introduced, Reinforced, or Mastered.");
        }

        var ownershipError = await EnsureCourseOwnedByInstructorAsync<OutcomeMappingDto>(
            courseCode, instructorId, cancellationToken);
        if (ownershipError is not null)
        {
            return ownershipError;
        }

        if (!await IloExistsAsync(courseCode, iloCode, cancellationToken))
        {
            return OutcomeResult<OutcomeMappingDto>.NotFound(
                "ILO not found.",
                $"ILO '{iloCode}' does not exist for course '{courseCode}'.",
                "Create the ILO on the course first before mapping it to a PLO.");
        }

        if (!await PloExistsAsync(request.ProgramID, ploCode, cancellationToken))
        {
            return OutcomeResult<OutcomeMappingDto>.NotFound(
                "PLO not found.",
                $"PLO '{ploCode}' does not exist for program {request.ProgramID}.",
                "Select an existing program and PLO code, then try again.");
        }

        var existingMappingId = await FindMappingIdAsync(courseCode, iloCode, request.ProgramID, ploCode, cancellationToken);
        if (existingMappingId.HasValue)
        {
            return OutcomeResult<OutcomeMappingDto>.Conflict(
                "Outcome mapping already exists.",
                $"'{courseCode}' '{iloCode}' is already mapped to '{ploCode}' in program {request.ProgramID}.",
                "Review the existing mapping or choose a different ILO/PLO pair.");
        }

        var result = await sqlExecutor.QueryWithResultAsync(
            "dbo.MapILOToPLO",
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ILOCode", iloCode),
                new SqlParameter("@ProgramID", request.ProgramID),
                new SqlParameter("@PLOCode", ploCode),
                new SqlParameter("@CoverageLevel", coverageLevel),
                new SqlParameter("@IsAssessmentPoint", request.IsAssessmentPoint)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        // dbo.MapILOToPLO only prints messages on failure (without an 'Error:' prefix).
        if (result.ErrorMessage is not null || result.Messages.Count > 0)
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Outcome mapping failed.",
                result.ErrorMessage ?? result.Messages.FirstOrDefault() ?? "The outcome mapping could not be created.",
                "Verify the ILO, PLO, and coverage level, then try again.");
        }

        var mappingId = ExtractPositiveInt(result.Rows.FirstOrDefault(), "MappingID")
            ?? await FindMappingIdAsync(courseCode, iloCode, request.ProgramID, ploCode, cancellationToken);

        if (mappingId is null)
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Outcome mapping failed.",
                "The stored procedure did not create or return a mapping record.",
                "Verify that the ILO and PLO exist and try again.");
        }

        var created = await GetMappingByIdAsync(mappingId.Value, cancellationToken);
        if (created is null)
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Outcome mapping failed.",
                $"Mapping {mappingId.Value} could not be loaded after creation.",
                "Refresh the mappings list and verify the mapping was saved.");
        }

        return OutcomeResult<OutcomeMappingDto>.Created(created);
    }

    /// <summary>
    /// Approves or rejects an outcome mapping via dbo.ReviewOutcomeMapping.
    /// </summary>
    public async Task<OutcomeResult<OutcomeMappingDto>> ReviewOutcomeMappingAsync(
        int mappingId,
        ReviewOutcomeMappingRequest request,
        CancellationToken cancellationToken = default)
    {
        var mappingStatus = MatchAllowedValue(request.MappingStatus, AllowedReviewStatuses);
        if (mappingStatus is null)
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Mapping review failed.",
                $"'{request.MappingStatus.Trim()}' is not a valid review status.",
                "Choose Approved or Rejected.");
        }

        var existing = await GetMappingByIdAsync(mappingId, cancellationToken);
        if (existing is null)
        {
            return OutcomeResult<OutcomeMappingDto>.NotFound(
                "Mapping not found.",
                $"No outcome mapping exists with MappingID {mappingId}.",
                "Refresh the mappings list and select an existing mapping.");
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.ReviewOutcomeMapping",
            [
                new SqlParameter("@MappingID", mappingId),
                new SqlParameter("@MappingStatus", mappingStatus)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (!IsExpectedSuccess(result, "Mapping reviewed."))
        {
            return OutcomeResult<OutcomeMappingDto>.BadRequest(
                "Mapping review failed.",
                ExtractProcedureFailureReason(result, "The outcome mapping could not be reviewed."),
                "Choose Approved or Rejected for an existing mapping and try again.");
        }

        var updated = await GetMappingByIdAsync(mappingId, cancellationToken)
            ?? existing with { MappingStatus = mappingStatus };

        return OutcomeResult<OutcomeMappingDto>.Ok(updated);
    }

    /// <summary>
    /// Retrieves the curriculum map of a program via dbo.ViewProgramCurriculumMap.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<CurriculumMapEntryDto>>> GetProgramCurriculumMapAsync(
        int programId,
        CancellationToken cancellationToken = default)
    {
        var programError = await EnsureProgramExistsAsync<IReadOnlyList<CurriculumMapEntryDto>>(
            programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewProgramCurriculumMap(@ProgramID) ORDER BY PLOCode, CourseCode, ILOCode",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);

        var entries = rows.Select(r => new CurriculumMapEntryDto(
            GetString(r, "PLOCode"),
            GetString(r, "PLOStatement"),
            GetString(r, "CourseCode"),
            GetString(r, "ILOCode"),
            GetString(r, "ILOStatement"),
            GetString(r, "CoverageLevel"),
            Convert.ToBoolean(r["IsAssessmentPoint"]),
            GetString(r, "MappingStatus"))).ToList();

        return OutcomeResult<IReadOnlyList<CurriculumMapEntryDto>>.Ok(entries);
    }

    /// <summary>
    /// Retrieves the PLO coverage summary of a program via dbo.GetPLOCoverageSummary.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<PloCoverageSummaryDto>>> GetPloCoverageSummaryAsync(
        int programId,
        CancellationToken cancellationToken = default)
    {
        var programError = await EnsureProgramExistsAsync<IReadOnlyList<PloCoverageSummaryDto>>(
            programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetPLOCoverageSummary(@ProgramID) ORDER BY PLOCode",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);

        var summary = rows.Select(r => new PloCoverageSummaryDto(
            GetString(r, "PLOCode"),
            GetString(r, "Statement"),
            Convert.ToInt32(r["IntroducedCourses"] ?? 0),
            Convert.ToInt32(r["ReinforcedCourses"] ?? 0),
            Convert.ToInt32(r["MasteredCourses"] ?? 0),
            Convert.ToInt32(r["AssessmentPoints"] ?? 0))).ToList();

        return OutcomeResult<IReadOnlyList<PloCoverageSummaryDto>>.Ok(summary);
    }

    /// <summary>
    /// Lists PLOs of a program not covered by any approved mapping via dbo.GetUncoveredPLOs.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<UncoveredPloDto>>> GetUncoveredPlosAsync(
        int programId,
        CancellationToken cancellationToken = default)
    {
        var programError = await EnsureProgramExistsAsync<IReadOnlyList<UncoveredPloDto>>(
            programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetUncoveredPLOs(@ProgramID) ORDER BY PLOCode",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);

        var uncovered = rows.Select(r => new UncoveredPloDto(
            GetString(r, "PLOCode"),
            GetString(r, "Statement"))).ToList();

        return OutcomeResult<IReadOnlyList<UncoveredPloDto>>.Ok(uncovered);
    }

    /// <summary>
    /// Lists course offerings taught by the signed-in instructor (filtered by semester via dbo.ViewMyCourseOfferings when provided).
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<InstructorOfferingDto>>> GetMyOfferingsAsync(
        int instructorId,
        int? semesterId,
        CancellationToken cancellationToken = default)
    {
        if (semesterId.HasValue)
        {
            var semesterLabel = await GetSemesterLabelAsync(semesterId.Value, cancellationToken);
            if (semesterLabel is null)
            {
                return OutcomeResult<IReadOnlyList<InstructorOfferingDto>>.NotFound(
                    "Semester not found.",
                    $"No semester exists with SemesterID {semesterId.Value}.",
                    "Select an existing semester from the list.");
            }

            var rows = await sqlExecutor.QueryAsync(
                "SELECT * FROM dbo.ViewMyCourseOfferings(@InstructorID, @SemesterID) ORDER BY CourseCode, SectionID",
                [
                    new SqlParameter("@InstructorID", instructorId),
                    new SqlParameter("@SemesterID", semesterId.Value)
                ],
                cancellationToken: cancellationToken);

            var offerings = rows.Select(r => new InstructorOfferingDto(
                semesterId.Value,
                semesterLabel,
                GetString(r, "CourseCode"),
                GetString(r, "CourseTitle"),
                GetString(r, "SectionID"),
                GetNullableString(r, "DeliveryMode"),
                Convert.ToInt32(r["EnrolledCount"]),
                GetNullableString(r, "Status"))).ToList();

            return OutcomeResult<IReadOnlyList<InstructorOfferingDto>>.Ok(offerings);
        }

        var allRows = await sqlExecutor.QueryAsync(
            """
            SELECT co.SemesterID,
                   s.Name + ' ' + s.AcademicYear AS Semester,
                   co.CourseCode,
                   c.Title AS CourseTitle,
                   co.SectionID,
                   co.DeliveryMode,
                   co.EnrolledCount,
                   co.Status
            FROM dbo.Course_Offering co
            JOIN dbo.Course c ON c.CourseCode = co.CourseCode
            JOIN dbo.Semester s ON s.SemesterID = co.SemesterID
            WHERE co.InstructorID = @InstructorID
            ORDER BY s.StartDate DESC, co.CourseCode, co.SectionID
            """,
            [new SqlParameter("@InstructorID", instructorId)],
            cancellationToken: cancellationToken);

        var allOfferings = allRows.Select(r => new InstructorOfferingDto(
            Convert.ToInt32(r["SemesterID"]),
            GetString(r, "Semester"),
            GetString(r, "CourseCode"),
            GetString(r, "CourseTitle"),
            GetString(r, "SectionID"),
            GetNullableString(r, "DeliveryMode"),
            Convert.ToInt32(r["EnrolledCount"]),
            GetNullableString(r, "Status"))).ToList();

        return OutcomeResult<IReadOnlyList<InstructorOfferingDto>>.Ok(allOfferings);
    }

    /// <summary>
    /// Lists recorded assessments for an instructor's course offering via dbo.ViewOfferingAssessments.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<OfferingAssessmentDto>>> GetOfferingAssessmentsAsync(
        string courseCode,
        int semesterId,
        string sectionId,
        int instructorId,
        CancellationToken cancellationToken = default)
    {
        var code = courseCode.Trim();
        var section = sectionId.Trim();

        if (string.IsNullOrEmpty(code) || semesterId <= 0 || string.IsNullOrEmpty(section))
        {
            return OutcomeResult<IReadOnlyList<OfferingAssessmentDto>>.BadRequest(
                "Invalid offering query.",
                "CourseCode, a positive SemesterID, and SectionID are required.",
                "Select one of your course offerings and try again.");
        }

        var ownershipError = await EnsureOfferingOwnedByInstructorAsync<IReadOnlyList<OfferingAssessmentDto>>(
            code, semesterId, section, instructorId, cancellationToken);
        if (ownershipError is not null)
        {
            return ownershipError;
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewOfferingAssessments(@CourseCode, @SemesterID, @SectionID) ORDER BY AssessmentID DESC",
            [
                new SqlParameter("@CourseCode", code),
                new SqlParameter("@SemesterID", semesterId),
                new SqlParameter("@SectionID", section)
            ],
            cancellationToken: cancellationToken);

        var assessments = rows.Select(r => new OfferingAssessmentDto(
            Convert.ToInt32(r["AssessmentID"]),
            GetString(r, "ILOCode"),
            GetString(r, "Instrument"),
            Convert.ToDecimal(r["TargetThreshold"]),
            Convert.ToDecimal(r["AttainedValue"]),
            GetString(r, "Result"))).ToList();

        return OutcomeResult<IReadOnlyList<OfferingAssessmentDto>>.Ok(assessments);
    }

    /// <summary>
    /// Records an ILO assessment result in an instructor's course offering via dbo.RecordOutcomeAssessment.
    /// </summary>
    public async Task<OutcomeResult<RecordedAssessmentDto>> RecordOutcomeAssessmentAsync(
        int instructorId,
        RecordOutcomeAssessmentRequest request,
        CancellationToken cancellationToken = default)
    {
        var courseCode = request.CourseCode.Trim();
        var iloCode = request.ILOCode.Trim();
        var sectionId = request.SectionID.Trim();
        var instrument = request.Instrument.Trim();
        var description = TrimToNull(request.Description);
        var analysisNotes = TrimToNull(request.AnalysisNotes);

        if (string.IsNullOrEmpty(courseCode) ||
            string.IsNullOrEmpty(iloCode) ||
            string.IsNullOrEmpty(sectionId) ||
            string.IsNullOrEmpty(instrument))
        {
            return OutcomeResult<RecordedAssessmentDto>.BadRequest(
                "Assessment not recorded.",
                "CourseCode, ILOCode, SectionID, and Instrument must not be empty.",
                "Complete all required assessment fields and try again.");
        }

        var ownershipError = await EnsureOfferingOwnedByInstructorAsync<RecordedAssessmentDto>(
            courseCode, request.SemesterID, sectionId, instructorId, cancellationToken);
        if (ownershipError is not null)
        {
            return ownershipError;
        }

        if (!await IloExistsAsync(courseCode, iloCode, cancellationToken))
        {
            return OutcomeResult<RecordedAssessmentDto>.NotFound(
                "ILO not found.",
                $"ILO '{iloCode}' does not exist for course '{courseCode}'.",
                "Select an ILO defined for this course and try again.");
        }

        var mappingMatches = await sqlExecutor.ExecuteScalarAsync<int>(
            """
            SELECT COUNT(*)
            FROM dbo.Outcome_Mapping
            WHERE MappingID = @MappingID
              AND CourseCode = @CourseCode
              AND ILOCode = @ILOCode
            """,
            [
                new SqlParameter("@MappingID", request.MappingID),
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ILOCode", iloCode)
            ],
            CommandType.Text,
            cancellationToken);

        if (mappingMatches == 0)
        {
            return OutcomeResult<RecordedAssessmentDto>.NotFound(
                "Outcome mapping not found.",
                $"Mapping {request.MappingID} does not exist for '{courseCode}' '{iloCode}'.",
                "Select a valid mapping for this course ILO and try again.");
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.RecordOutcomeAssessment",
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ILOCode", iloCode),
                new SqlParameter("@SemesterID", request.SemesterID),
                new SqlParameter("@SectionID", sectionId),
                new SqlParameter("@MappingID", request.MappingID),
                new SqlParameter("@Instrument", instrument),
                new SqlParameter("@Description", ToDbNull(description)),
                new SqlParameter("@TargetThreshold", request.TargetThreshold),
                new SqlParameter("@AttainedValue", request.AttainedValue),
                new SqlParameter("@SampleSize", (object?)request.SampleSize ?? DBNull.Value),
                new SqlParameter("@AnalysisNotes", ToDbNull(analysisNotes))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return OutcomeResult<RecordedAssessmentDto>.BadRequest(
                "Assessment not recorded.",
                result.ErrorMessage,
                "Check the offering, ILO, mapping, thresholds, and sample size, then try again.");
        }

        var recordedRows = await sqlExecutor.QueryAsync(
            """
            SELECT TOP 1 AssessmentID, TargetMet
            FROM dbo.Outcome_Assessment
            WHERE CourseCode = @CourseCode
              AND ILOCode = @ILOCode
              AND SemesterID = @SemesterID
              AND SectionID = @SectionID
              AND MappingID = @MappingID
              AND Instrument = @Instrument
            ORDER BY AssessmentID DESC
            """,
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ILOCode", iloCode),
                new SqlParameter("@SemesterID", request.SemesterID),
                new SqlParameter("@SectionID", sectionId),
                new SqlParameter("@MappingID", request.MappingID),
                new SqlParameter("@Instrument", instrument)
            ],
            cancellationToken: cancellationToken);

        var assessmentId = recordedRows.Count > 0 ? Convert.ToInt32(recordedRows[0]["AssessmentID"]) : 0;
        var targetMet = recordedRows.Count > 0
            ? Convert.ToInt32(recordedRows[0]["TargetMet"]) == 1
            : request.AttainedValue >= request.TargetThreshold;
        var message = result.Messages.LastOrDefault() ?? "Outcome assessment recorded.";

        return OutcomeResult<RecordedAssessmentDto>.Created(new RecordedAssessmentDto(
            assessmentId,
            courseCode,
            iloCode,
            request.SemesterID,
            sectionId,
            request.MappingID,
            instrument,
            request.TargetThreshold,
            request.AttainedValue,
            targetMet,
            message));
    }

    /// <summary>
    /// Lists all unmet assessments belonging to the signed-in instructor via dbo.ViewUnmetAssessments.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<UnmetAssessmentDto>>> GetUnmetAssessmentsAsync(
        int instructorId,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewUnmetAssessments(@InstructorID) ORDER BY AssessmentID DESC",
            [new SqlParameter("@InstructorID", instructorId)],
            cancellationToken: cancellationToken);

        var items = rows.Select(r => new UnmetAssessmentDto(
            Convert.ToInt32(r["AssessmentID"]),
            GetString(r, "CourseCode"),
            GetString(r, "ILOCode"),
            GetString(r, "ILOStatement"),
            GetString(r, "Semester"),
            GetString(r, "SectionID"),
            GetString(r, "Instrument"),
            Convert.ToDecimal(r["TargetThreshold"]),
            Convert.ToDecimal(r["AttainedValue"]),
            GetNullableString(r, "CorrectiveAction"))).ToList();

        return OutcomeResult<IReadOnlyList<UnmetAssessmentDto>>.Ok(items);
    }

    /// <summary>
    /// Adds a corrective action to an unmet assessment owned by the signed-in instructor via dbo.AddCorrectiveAction.
    /// </summary>
    public async Task<OutcomeResult<OutcomeActionMessage>> AddCorrectiveActionAsync(
        int assessmentId,
        int instructorId,
        AddCorrectiveActionRequest request,
        CancellationToken cancellationToken = default)
    {
        var correctiveAction = request.CorrectiveAction.Trim();
        if (string.IsNullOrEmpty(correctiveAction))
        {
            return OutcomeResult<OutcomeActionMessage>.BadRequest(
                "Corrective action not saved.",
                "The corrective action text is empty.",
                "Describe the corrective action you plan to take and submit again.");
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT oa.AssessmentID, oa.TargetMet, co.InstructorID
            FROM dbo.Outcome_Assessment oa
            JOIN dbo.Course_Offering co
              ON co.CourseCode = oa.CourseCode
             AND co.SemesterID = oa.SemesterID
             AND co.SectionID = oa.SectionID
            WHERE oa.AssessmentID = @AssessmentID
            """,
            [new SqlParameter("@AssessmentID", assessmentId)],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return OutcomeResult<OutcomeActionMessage>.NotFound(
                "Assessment not found.",
                $"No outcome assessment exists with AssessmentID {assessmentId}.",
                "Refresh your unmet assessments list and select an existing assessment.");
        }

        var ownerId = Convert.ToInt32(rows[0]["InstructorID"]);
        if (ownerId != instructorId)
        {
            return OutcomeResult<OutcomeActionMessage>.Forbidden(
                "You can only add corrective actions to assessments in your own course offerings.",
                "Open one of your own unmet assessments to record a corrective action.");
        }

        var targetMet = Convert.ToInt32(rows[0]["TargetMet"]) == 1;
        if (targetMet)
        {
            return OutcomeResult<OutcomeActionMessage>.BadRequest(
                "Corrective action not allowed.",
                $"Assessment {assessmentId} already met its target.",
                "Select an assessment whose attained value is below the target threshold.");
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AddCorrectiveAction",
            [
                new SqlParameter("@AssessmentID", assessmentId),
                new SqlParameter("@CorrectiveAction", correctiveAction)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return OutcomeResult<OutcomeActionMessage>.BadRequest(
                "Corrective action not saved.",
                result.ErrorMessage,
                "Verify the assessment needs a corrective action and try again.");
        }

        return OutcomeResult<OutcomeActionMessage>.Ok(
            new OutcomeActionMessage(result.Messages.LastOrDefault() ?? "Corrective action added."));
    }

    /// <summary>
    /// Tracks assessment results over time for a course ILO via dbo.TrackCorrectiveActionEffect,
    /// restricting instructors to courses they teach while allowing Curriculum Reviewers full access.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<CorrectiveActionEffectDto>>> TrackCorrectiveActionEffectAsync(
        string courseCode,
        string iloCode,
        int callerMemberId,
        bool isReviewer,
        CancellationToken cancellationToken = default)
    {
        var code = courseCode.Trim();
        var targetIloCode = iloCode.Trim();

        if (string.IsNullOrEmpty(code) || string.IsNullOrEmpty(targetIloCode))
        {
            return OutcomeResult<IReadOnlyList<CorrectiveActionEffectDto>>.BadRequest(
                "Invalid ILO query.",
                "CourseCode and ILOCode are required.",
                "Provide a valid course code and ILO code and try again.");
        }

        var accessError = await EnsureCourseAccessAsync<IReadOnlyList<CorrectiveActionEffectDto>>(
            code, callerMemberId, isReviewer, cancellationToken);
        if (accessError is not null)
        {
            return accessError;
        }

        if (!await IloExistsAsync(code, targetIloCode, cancellationToken))
        {
            return OutcomeResult<IReadOnlyList<CorrectiveActionEffectDto>>.NotFound(
                "ILO not found.",
                $"ILO '{targetIloCode}' does not exist for course '{code}'.",
                "Verify the course code and ILO code and try again.");
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.TrackCorrectiveActionEffect(@CourseCode, @ILOCode) ORDER BY StartDate",
            [
                new SqlParameter("@CourseCode", code),
                new SqlParameter("@ILOCode", targetIloCode)
            ],
            cancellationToken: cancellationToken);

        var effects = rows.Select(r => new CorrectiveActionEffectDto(
            Convert.ToInt32(r["SemesterID"]),
            GetString(r, "Semester"),
            DateOnly.FromDateTime(Convert.ToDateTime(r["StartDate"])),
            GetString(r, "SectionID"),
            GetString(r, "Instrument"),
            Convert.ToDecimal(r["TargetThreshold"]),
            Convert.ToDecimal(r["AttainedValue"]),
            GetString(r, "Result"),
            GetNullableString(r, "CorrectiveAction"))).ToList();

        return OutcomeResult<IReadOnlyList<CorrectiveActionEffectDto>>.Ok(effects);
    }

    /// <summary>
    /// Computes PLO attainment rate(s) for a program in a semester via dbo.GetPLOAttainment.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<PloAttainmentDto>>> GetPloAttainmentAsync(
        int programId,
        int semesterId,
        string? ploCode,
        CancellationToken cancellationToken = default)
    {
        if (semesterId <= 0)
        {
            return OutcomeResult<IReadOnlyList<PloAttainmentDto>>.BadRequest(
                "Invalid semester.",
                "A positive SemesterID is required.",
                "Select a semester from the list and try again.");
        }

        var programError = await EnsureProgramExistsAsync<IReadOnlyList<PloAttainmentDto>>(
            programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        var semesterLabel = await GetSemesterLabelAsync(semesterId, cancellationToken);
        if (semesterLabel is null)
        {
            return OutcomeResult<IReadOnlyList<PloAttainmentDto>>.NotFound(
                "Semester not found.",
                $"No semester exists with SemesterID {semesterId}.",
                "Select an existing semester and try again.");
        }

        var trimmedPloCode = TrimToNull(ploCode);
        if (trimmedPloCode is not null && !await PloExistsAsync(programId, trimmedPloCode, cancellationToken))
        {
            return OutcomeResult<IReadOnlyList<PloAttainmentDto>>.NotFound(
                "PLO not found.",
                $"PLO '{trimmedPloCode}' does not exist for program {programId}.",
                "Select an existing PLO for this program or omit ploCode to view all PLOs.");
        }

        var ploFilter = trimmedPloCode is null ? string.Empty : "AND p.PLOCode = @PLOCode";
        var parameters = new List<SqlParameter>
        {
            new("@ProgramID", programId),
            new("@SemesterID", semesterId)
        };
        if (trimmedPloCode is not null)
        {
            parameters.Add(new SqlParameter("@PLOCode", trimmedPloCode));
        }

        var rows = await sqlExecutor.QueryAsync(
            $"""
            SELECT p.ProgramID,
                   p.PLOCode,
                   p.Statement,
                   p.Category,
                   dbo.GetPLOAttainment(p.ProgramID, p.PLOCode, @SemesterID) AS AttainmentRate
            FROM dbo.PLO p
            WHERE p.ProgramID = @ProgramID
              {ploFilter}
            ORDER BY p.PLOCode
            """,
            parameters,
            cancellationToken: cancellationToken);

        var items = rows.Select(r => new PloAttainmentDto(
            Convert.ToInt32(r["ProgramID"]),
            semesterId,
            semesterLabel,
            GetString(r, "PLOCode"),
            GetString(r, "Statement"),
            GetNullableString(r, "Category"),
            r["AttainmentRate"] is null ? null : Convert.ToDecimal(r["AttainmentRate"]))).ToList();

        return OutcomeResult<IReadOnlyList<PloAttainmentDto>>.Ok(items);
    }

    /// <summary>
    /// Lists assessments below target for a program and semester via dbo.ViewAssessmentsBelowTarget.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<AssessmentBelowTargetDto>>> GetAssessmentsBelowTargetAsync(
        int programId,
        int semesterId,
        CancellationToken cancellationToken = default)
    {
        if (semesterId <= 0)
        {
            return OutcomeResult<IReadOnlyList<AssessmentBelowTargetDto>>.BadRequest(
                "Invalid semester.",
                "A positive SemesterID is required.",
                "Select a semester from the list and try again.");
        }

        var programError = await EnsureProgramExistsAsync<IReadOnlyList<AssessmentBelowTargetDto>>(
            programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        if (await GetSemesterLabelAsync(semesterId, cancellationToken) is null)
        {
            return OutcomeResult<IReadOnlyList<AssessmentBelowTargetDto>>.NotFound(
                "Semester not found.",
                $"No semester exists with SemesterID {semesterId}.",
                "Select an existing semester and try again.");
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewAssessmentsBelowTarget(@ProgramID, @SemesterID) ORDER BY AssessmentID DESC",
            [
                new SqlParameter("@ProgramID", programId),
                new SqlParameter("@SemesterID", semesterId)
            ],
            cancellationToken: cancellationToken);

        var items = rows.Select(r => new AssessmentBelowTargetDto(
            Convert.ToInt32(r["AssessmentID"]),
            GetString(r, "CourseCode"),
            GetString(r, "CourseTitle"),
            GetString(r, "ILOCode"),
            GetString(r, "SectionID"),
            GetString(r, "PLOCode"),
            GetString(r, "Instrument"),
            Convert.ToDecimal(r["TargetThreshold"]),
            Convert.ToDecimal(r["AttainedValue"]),
            GetNullableString(r, "CorrectiveAction"))).ToList();

        return OutcomeResult<IReadOnlyList<AssessmentBelowTargetDto>>.Ok(items);
    }

    /// <summary>
    /// Retrieves semester-over-semester attainment trend for a program via dbo.GetAttainmentTrend.
    /// </summary>
    public async Task<OutcomeResult<IReadOnlyList<AttainmentTrendDto>>> GetAttainmentTrendAsync(
        int programId,
        CancellationToken cancellationToken = default)
    {
        var programError = await EnsureProgramExistsAsync<IReadOnlyList<AttainmentTrendDto>>(
            programId, cancellationToken);
        if (programError is not null)
        {
            return programError;
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetAttainmentTrend(@ProgramID) ORDER BY StartDate",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);

        var trend = rows.Select(r => new AttainmentTrendDto(
            Convert.ToInt32(r["SemesterID"]),
            GetString(r, "Semester"),
            DateOnly.FromDateTime(Convert.ToDateTime(r["StartDate"])),
            Convert.ToInt32(r["TotalAssessments"]),
            Convert.ToInt32(r["MetAssessments"]),
            Convert.ToDecimal(r["MetPercentage"]))).ToList();

        return OutcomeResult<IReadOnlyList<AttainmentTrendDto>>.Ok(trend);
    }

    private async Task<OutcomeResult<T>?> EnsureCourseAccessAsync<T>(
        string courseCode,
        int callerMemberId,
        bool isReviewer,
        CancellationToken cancellationToken)
    {
        if (isReviewer)
        {
            return await CourseExistsAsync(courseCode, cancellationToken)
                ? null
                : OutcomeResult<T>.NotFound(
                    "Course not found.",
                    $"No course exists with CourseCode '{courseCode}'.",
                    "Verify the course code and try again.");
        }

        return await EnsureCourseOwnedByInstructorAsync<T>(courseCode, callerMemberId, cancellationToken);
    }

    private async Task<OutcomeResult<T>?> EnsureCourseOwnedByInstructorAsync<T>(
        string courseCode,
        int instructorId,
        CancellationToken cancellationToken)
    {
        if (!await CourseExistsAsync(courseCode, cancellationToken))
        {
            return OutcomeResult<T>.NotFound(
                "Course not found.",
                $"No course exists with CourseCode '{courseCode}'.",
                "Select an existing course and try again.");
        }

        var count = await sqlExecutor.ExecuteScalarAsync<int>(
            """
            SELECT COUNT(*)
            FROM dbo.Course_Offering
            WHERE CourseCode = @CourseCode
              AND InstructorID = @InstructorID
            """,
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@InstructorID", instructorId)
            ],
            CommandType.Text,
            cancellationToken);

        if (count == 0)
        {
            return OutcomeResult<T>.Forbidden(
                $"You are not assigned as an instructor for course '{courseCode}'.",
                "Select one of the courses you teach in the Learning Outcomes page and try again.");
        }

        return null;
    }

    private async Task<OutcomeResult<T>?> EnsureOfferingOwnedByInstructorAsync<T>(
        string courseCode,
        int semesterId,
        string sectionId,
        int instructorId,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT InstructorID
            FROM dbo.Course_Offering
            WHERE CourseCode = @CourseCode
              AND SemesterID = @SemesterID
              AND SectionID = @SectionID
            """,
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@SemesterID", semesterId),
                new SqlParameter("@SectionID", sectionId)
            ],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return OutcomeResult<T>.NotFound(
                "Course offering not found.",
                $"No course offering exists for '{courseCode}' section '{sectionId}' in semester {semesterId}.",
                "Verify the course code, semester, and section from your offerings list.");
        }

        var ownerId = Convert.ToInt32(rows[0]["InstructorID"]);
        if (ownerId != instructorId)
        {
            return OutcomeResult<T>.Forbidden(
                $"You are not the assigned instructor for '{courseCode}' section '{sectionId}' in semester {semesterId}.",
                "Select one of your own course offerings in the Learning Outcomes page and try again.");
        }

        return null;
    }

    private async Task<OutcomeResult<T>?> EnsureProgramExistsAsync<T>(
        int programId,
        CancellationToken cancellationToken)
    {
        if (programId <= 0)
        {
            return OutcomeResult<T>.BadRequest(
                "Invalid program.",
                "A positive ProgramID is required.",
                "Select an existing program and try again.");
        }

        var count = await sqlExecutor.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM dbo.Program WHERE ProgramID = @ProgramID",
            [new SqlParameter("@ProgramID", programId)],
            CommandType.Text,
            cancellationToken);

        return count == 0
            ? OutcomeResult<T>.NotFound(
                "Program not found.",
                $"No program exists with ProgramID {programId}.",
                "Select an existing program from the dropdown list and try again.")
            : null;
    }

    private async Task<string?> GetSemesterLabelAsync(int semesterId, CancellationToken cancellationToken) =>
        await sqlExecutor.ExecuteScalarAsync<string?>(
            "SELECT Name + ' ' + AcademicYear FROM dbo.Semester WHERE SemesterID = @SemesterID",
            [new SqlParameter("@SemesterID", semesterId)],
            CommandType.Text,
            cancellationToken);

    private async Task<bool> CourseExistsAsync(string courseCode, CancellationToken cancellationToken) =>
        await sqlExecutor.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM dbo.Course WHERE CourseCode = @CourseCode",
            [new SqlParameter("@CourseCode", courseCode)],
            CommandType.Text,
            cancellationToken) > 0;

    private async Task<bool> IloExistsAsync(string courseCode, string iloCode, CancellationToken cancellationToken) =>
        await sqlExecutor.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM dbo.ILO WHERE CourseCode = @CourseCode AND ILOCode = @ILOCode",
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ILOCode", iloCode)
            ],
            CommandType.Text,
            cancellationToken) > 0;

    private async Task<bool> PloExistsAsync(int programId, string ploCode, CancellationToken cancellationToken) =>
        await sqlExecutor.ExecuteScalarAsync<int>(
            "SELECT COUNT(*) FROM dbo.PLO WHERE ProgramID = @ProgramID AND PLOCode = @PLOCode",
            [
                new SqlParameter("@ProgramID", programId),
                new SqlParameter("@PLOCode", ploCode)
            ],
            CommandType.Text,
            cancellationToken) > 0;

    private async Task<int?> FindMappingIdAsync(
        string courseCode,
        string iloCode,
        int programId,
        string ploCode,
        CancellationToken cancellationToken) =>
        await sqlExecutor.ExecuteScalarAsync<int?>(
            """
            SELECT MappingID
            FROM dbo.Outcome_Mapping
            WHERE CourseCode = @CourseCode
              AND ILOCode = @ILOCode
              AND ProgramID = @ProgramID
              AND PLOCode = @PLOCode
            """,
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ILOCode", iloCode),
                new SqlParameter("@ProgramID", programId),
                new SqlParameter("@PLOCode", ploCode)
            ],
            CommandType.Text,
            cancellationToken);

    private async Task<OutcomeMappingDto?> GetMappingByIdAsync(int mappingId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT om.MappingID,
                   om.ProgramID,
                   pr.Name AS ProgramName,
                   om.PLOCode,
                   p.Statement AS PLOStatement,
                   om.CourseCode,
                   c.Title AS CourseTitle,
                   om.ILOCode,
                   i.Statement AS ILOStatement,
                   om.CoverageLevel,
                   om.IsAssessmentPoint,
                   om.MappingStatus
            FROM dbo.Outcome_Mapping om
            JOIN dbo.Program pr ON pr.ProgramID = om.ProgramID
            JOIN dbo.PLO p ON p.ProgramID = om.ProgramID AND p.PLOCode = om.PLOCode
            JOIN dbo.Course c ON c.CourseCode = om.CourseCode
            JOIN dbo.ILO i ON i.CourseCode = om.CourseCode AND i.ILOCode = om.ILOCode
            WHERE om.MappingID = @MappingID
            """,
            [new SqlParameter("@MappingID", mappingId)],
            cancellationToken: cancellationToken);

        return rows.Count == 0 ? null : MapOutcomeMappingRow(rows[0]);
    }

    private static OutcomeMappingDto MapOutcomeMappingRow(Dictionary<string, object?> row) =>
        new(
            Convert.ToInt32(row["MappingID"]),
            Convert.ToInt32(row["ProgramID"]),
            GetString(row, "ProgramName"),
            GetString(row, "PLOCode"),
            GetString(row, "PLOStatement"),
            GetString(row, "CourseCode"),
            GetString(row, "CourseTitle"),
            GetString(row, "ILOCode"),
            GetString(row, "ILOStatement"),
            GetString(row, "CoverageLevel"),
            Convert.ToBoolean(row["IsAssessmentPoint"]),
            GetString(row, "MappingStatus"));

    private static bool IsExpectedSuccess(SqlExecutionResult result, string expectedSuccessMessage) =>
        result.ErrorMessage is null &&
        result.Messages.Any(m => string.Equals(m, expectedSuccessMessage, StringComparison.OrdinalIgnoreCase));

    private static string ExtractProcedureFailureReason(SqlExecutionResult result, string fallback) =>
        result.ErrorMessage ?? result.Messages.FirstOrDefault() ?? fallback;

    private static int? ExtractPositiveInt(Dictionary<string, object?>? row, string columnName)
    {
        if (row is null || !row.TryGetValue(columnName, out var value) || value is null || value is DBNull)
        {
            return null;
        }

        var parsed = Convert.ToInt32(value);
        return parsed > 0 ? parsed : null;
    }

    private static string? MatchAllowedValue(string? value, string[] allowedValues)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var trimmed = value.Trim();
        return allowedValues.FirstOrDefault(v => string.Equals(v, trimmed, StringComparison.OrdinalIgnoreCase));
    }

    private static string GetString(Dictionary<string, object?> row, string column) =>
        row[column] as string ?? string.Empty;

    private static string? GetNullableString(Dictionary<string, object?> row, string column) =>
        row[column] as string;

    private static string? TrimToNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static object ToDbNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();
}
