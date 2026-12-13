USE GCAIMP;
GO

SET XACT_ABORT ON;

IF OBJECT_ID(N'dbo.Course', N'U') IS NULL
   OR OBJECT_ID(N'dbo.Semester', N'U') IS NULL
   OR OBJECT_ID(N'dbo.Academic_Member', N'U') IS NULL
BEGIN
    ;THROW 51000, 'Course, Semester, and Academic_Member must exist before applying the RAG material schema.', 1;
END;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.Course_Material', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.Course_Material (
            MaterialID           INT IDENTITY(1,1) PRIMARY KEY,
            CourseCode           VARCHAR(20) NOT NULL REFERENCES dbo.Course(CourseCode) ON DELETE CASCADE,
            SemesterID           INT NULL REFERENCES dbo.Semester(SemesterID),
            UploadedByMemberID   INT NOT NULL REFERENCES dbo.Academic_Member(MemberID),
            Category             VARCHAR(30) NOT NULL
                                 CHECK (Category IN ('Textbook', 'Slide', 'Assignment', 'Exam', 'PastExam')),
            Title                VARCHAR(200) NOT NULL,
            LectureNumber        INT NOT NULL DEFAULT 0 CHECK (LectureNumber >= 0),
            FileName             VARCHAR(260) NOT NULL,
            FilePath             VARCHAR(500) NOT NULL,
            ContentType          VARCHAR(100) NOT NULL,
            PageOrSlideCount     INT NOT NULL DEFAULT 0,
            ExtractedOutlineJson NVARCHAR(MAX) NULL,
            UploadedAt           DATETIME NOT NULL DEFAULT GETDATE()
        );
    END;

    IF OBJECT_ID(N'dbo.Material_Chunk', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.Material_Chunk (
            ChunkID        INT IDENTITY(1,1) PRIMARY KEY,
            MaterialID     INT NOT NULL REFERENCES dbo.Course_Material(MaterialID) ON DELETE CASCADE,
            ChunkIndex     INT NOT NULL,
            PageOrSlideNo  INT NULL,
            SectionTitle   NVARCHAR(250) NULL,
            TextContent    NVARCHAR(MAX) NOT NULL,
            TokenEstimate  INT NOT NULL DEFAULT 0,
            EmbeddingModel VARCHAR(100) NOT NULL,
            CreatedAt      DATETIME NOT NULL DEFAULT GETDATE()
        );
    END;

    IF OBJECT_ID(N'dbo.Curriculum_Evaluation', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.Curriculum_Evaluation (
            EvaluationID        INT IDENTITY(1,1) PRIMARY KEY,
            CourseCode          VARCHAR(20) NOT NULL REFERENCES dbo.Course(CourseCode) ON DELETE CASCADE,
            SemesterID          INT NULL REFERENCES dbo.Semester(SemesterID),
            RequestedByMemberID INT NOT NULL REFERENCES dbo.Academic_Member(MemberID),
            EvaluationType      VARCHAR(40) NOT NULL
                                CHECK (EvaluationType IN ('SlidesAndOrdering', 'ExamReadiness', 'FullCourse')),
            Status              VARCHAR(30) NOT NULL DEFAULT 'Completed'
                                CHECK (Status IN ('Pending', 'Completed', 'Failed')),
            OverallScore        DECIMAL(5,2) NULL,
            Summary             NVARCHAR(MAX) NULL,
            FindingsJson        NVARCHAR(MAX) NULL,
            CreatedAt           DATETIME NOT NULL DEFAULT GETDATE()
        );
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;

    THROW;
END CATCH;
GO
