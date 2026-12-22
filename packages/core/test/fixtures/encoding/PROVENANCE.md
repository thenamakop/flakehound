# Encoding fixtures

`powershell-5.1.xml` was written on 2026-12-23 by Windows PowerShell 5.1.26100.10248 on Windows 11,
with `write-report.cjs` run by Node, from this folder:

```powershell
node write-report.cjs > powershell-5.1.xml
```

PowerShell re-encodes the output as UTF-16 LE with a byte order mark and CRLF line endings. The XML
declaration still says UTF-8. The test names are ASCII, because PowerShell 5.1 reads the output of a
program with the console code page and would damage other characters before writing them.
