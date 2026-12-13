USE GCAIMP;
GO

SET XACT_ABORT ON;

IF OBJECT_ID(N'dbo.Course_Material', N'U') IS NULL
BEGIN
    ;THROW 51000, 'Course_Material must exist before enabling PastExam materials.', 1;
END;

BEGIN TRY
    BEGIN TRANSACTION;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.check_constraints
        WHERE parent_object_id = OBJECT_ID(N'dbo.Course_Material')
          AND definition LIKE N'%PastExam%'
    )
    BEGIN
        DECLARE @CategoryConstraint sysname;

        SELECT TOP (1) @CategoryConstraint = name
        FROM sys.check_constraints
        WHERE parent_object_id = OBJECT_ID(N'dbo.Course_Material')
          AND definition LIKE N'%Category%';

        IF @CategoryConstraint IS NOT NULL
        BEGIN
            DECLARE @DropConstraintSql nvarchar(max) =
                N'ALTER TABLE dbo.Course_Material DROP CONSTRAINT ' + QUOTENAME(@CategoryConstraint) + N';';
            EXEC sys.sp_executesql @DropConstraintSql;
        END;

        ALTER TABLE dbo.Course_Material WITH CHECK
        ADD CONSTRAINT CK_Course_Material_Category
            CHECK (Category IN ('Textbook', 'Slide', 'Assignment', 'Exam', 'PastExam'));
    END;

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRANSACTION;

    THROW;
END CATCH;
GO
