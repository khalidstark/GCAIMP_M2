USE GCAIMP;
GO

IF OBJECT_ID(N'dbo.TR_Course_Material_AfterDelete_Outbox', N'TR') IS NOT NULL
    DROP TRIGGER dbo.TR_Course_Material_AfterDelete_Outbox;
GO

IF OBJECT_ID(N'dbo.Vector_Sync_Outbox', N'U') IS NOT NULL
    DROP TABLE dbo.Vector_Sync_Outbox;
GO
