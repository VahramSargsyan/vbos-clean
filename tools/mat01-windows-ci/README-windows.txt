MAT-01 Windows qualification. Run START_MAT01_WINDOWS.cmd once, as the same user.
Send only MAT01_WINDOWS_RECEIPT.json. Never send secrets, database dumps or local logs.
Reuses the existing exact checkout; no download, install, remote database connection,
private backup, importer or migration. Only a new isolated synthetic local PG17
instance using existing Windows SSPI authentication; stops it after verification.
If any check is blocked, do not repeat or remove previous folders. No private
execution or rollback is qualified by this package. RELEASE_DISABLED remains.

PowerShell 7 (pwsh.exe) must already be available on PATH. If missing or unverified,
the launcher stops safely; no automatic installation or legacy PowerShell fallback.

The synthetic PostgreSQL cluster uses a newly created, checked ASCII-only path
under the existing user profile's AppData\Local. If this location cannot be
verified, stop; no alternate directory, ACL change or private operation.
