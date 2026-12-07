export function powershellCommand(script: string): string {
  return `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`;
}

// Windows PowerShell writes redirected output in the console code page, which
// cannot represent every character and maps some to control bytes. Scripts
// return data through this function: ASCII-only JSON survives any code page.
const ASCII_JSON = `function ConvertTo-AsciiJson($value) {
  $json = ConvertTo-Json -InputObject $value -Compress
  [regex]::Replace($json, '[^\\x00-\\x7F]', { param($m) '\\u{0:x4}' -f [int][char]$m.Value })
}`;

/** A command whose script writes its result with `ConvertTo-AsciiJson`. */
export function powershellJsonCommand(script: string): string {
  return powershellCommand(`${ASCII_JSON}\n${script}`);
}

export function powershellLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
