USE GCAIMP;
GO

SET XACT_ABORT ON;
BEGIN TRANSACTION;

INSERT INTO dbo.Vector_Sync_Outbox
    (MaterialID, CourseCode, Action, PayloadJson, Status)
SELECT
    m.MaterialID,
    m.CourseCode,
    'Upsert',
    NULL,
    'Pending'
FROM dbo.Course_Material AS m
WHERE EXISTS
(
    SELECT 1
    FROM dbo.Material_Chunk AS c
    WHERE c.MaterialID = m.MaterialID
);

COMMIT TRANSACTION;
GO
