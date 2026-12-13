USE GCAIMP;
GO

IF OBJECT_ID(N'dbo.Vector_Index_Registry', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Vector_Index_Registry (
        ModelIdentityHash CHAR(64) NOT NULL,
        ModelName          NVARCHAR(512) NOT NULL,
        Dimensions         INT NOT NULL CHECK (Dimensions BETWEEN 1 AND 3996),
        VectorBaseType     VARCHAR(8) NOT NULL CHECK (VectorBaseType IN ('float32', 'float16')),
        VectorTableName    SYSNAME NOT NULL UNIQUE,
        VectorIndexName    SYSNAME NOT NULL UNIQUE,
        CreatedAt          DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_Vector_Index_Registry PRIMARY KEY (ModelIdentityHash, Dimensions),
        CONSTRAINT CK_Vector_Index_Registry_DimensionBaseType CHECK
            ((VectorBaseType = 'float32' AND Dimensions <= 1998) OR
             (VectorBaseType = 'float16' AND Dimensions <= 3996))
    );
END;
GO
