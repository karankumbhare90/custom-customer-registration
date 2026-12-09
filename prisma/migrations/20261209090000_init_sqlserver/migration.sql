
BEGIN TRY
    BEGIN TRAN;

    CREATE TABLE [dbo].[Session] (
        [id] NVARCHAR(100) NOT NULL,
        [shop] NVARCHAR(1000) NOT NULL,
        [state] NVARCHAR(1000) NOT NULL,
        [isOnline] BIT NOT NULL CONSTRAINT [Session_isOnline_df] DEFAULT 0,
        [scope] NVARCHAR(1000),
        [expires] DATETIME2,
        [accessToken] NVARCHAR(1000) NOT NULL,
        [userId] BIGINT,
        [firstName] NVARCHAR(1000),
        [lastName] NVARCHAR(1000),
        [email] NVARCHAR(1000),
        [accountOwner] BIT NOT NULL CONSTRAINT [Session_accountOwner_df] DEFAULT 0,
        [locale] NVARCHAR(1000),
        [collaborator] BIT CONSTRAINT [Session_collaborator_df] DEFAULT 0,
        [emailVerified] BIT CONSTRAINT [Session_emailVerified_df] DEFAULT 0,
        [refreshToken] NVARCHAR(1000),
        [refreshTokenExpires] DATETIME2,
        CONSTRAINT [Session_pkey] PRIMARY KEY CLUSTERED ([id])
    );

    COMMIT TRAN;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0
        ROLLBACK TRAN;
    THROW;
END CATCH
