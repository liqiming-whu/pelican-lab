#requires -Version 7
param([string]$SevenZip = (Join-Path $env:ProgramFiles '7-Zip\7z.exe'))
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
$config = Get-Content -Raw -LiteralPath (Join-Path $root 'src-tauri/tauri.conf.json') | ConvertFrom-Json
$v = $package.version
if ($v -ne $config.version -or $v -notmatch '^\d+\.\d+\.\d+$') {throw 'Version metadata mismatch.'}
if (!(Test-Path -LiteralPath $SevenZip)) {throw '7-Zip is needed to verify the NSIS payload. Supply -SevenZip if installed elsewhere.'}
$out = (New-Item -ItemType Directory -Force -Path (Join-Path $root 'release')).FullName
$scratch = (New-Item -ItemType Directory -Path (Join-Path $root "qa/payload-$([guid]::NewGuid())") -Force).FullName
$base = "Pelican-Lab-$v-x64"
$binary = Join-Path $root 'src-tauri/target/release/pelican-lab.exe'
$nsis = Join-Path $root "src-tauri/target/release/bundle/nsis/Pelican Lab_$($v)_x64-setup.exe"
$portable = Join-Path $out "$base-Portable.exe"
$installer = Join-Path $out "$base-Setup.exe"
$zip = Join-Path $out "$base-Portable.zip"

function Test-PelicanArchive([string]$File) {
    & $SevenZip t $File | Out-Null
    if ($LASTEXITCODE -ne 0) {throw "Archive verification failed for $File"}
}
Test-PelicanArchive $nsis
& $SevenZip e $nsis "-o$scratch" 'pelican-lab.exe' | Out-Null
if ($LASTEXITCODE -ne 0) {throw 'Could not inspect the NSIS executable.'}
$payload = Join-Path $scratch 'pelican-lab.exe'
# The Tauri CLI temporarily records the selected bundle kind during packaging.
# Compare in memory only. Never modify either executable.
$raw = [IO.File]::ReadAllBytes($binary)
$packaged = [IO.File]::ReadAllBytes($payload)
$marker = '__TAURI_BUNDLE_TYPE_VAR_'
$offset = [Text.Encoding]::ASCII.GetString($raw).IndexOf($marker + 'UNK', [StringComparison]::Ordinal)
if ($offset -lt 0) {throw 'Unexpected Tauri bundle marker. Check the CLI before releasing.'}
[Text.Encoding]::ASCII.GetBytes('NSS').CopyTo($raw, $offset + $marker.Length)
if (![System.Linq.Enumerable]::SequenceEqual[byte]($raw, $packaged)) {throw 'Unexpected payload difference.'}
Copy-Item -LiteralPath $binary -Destination $portable -Force
Copy-Item -LiteralPath $nsis -Destination $installer -Force
if ((Get-FileHash $portable).Hash -ne (Get-FileHash $binary).Hash -or (Get-FileHash $installer).Hash -ne (Get-FileHash $nsis).Hash) {throw 'Copy verification failed.'}

# Only these files belong in the ZIP. Never distribute profiles, local DBs or test data.
$members = [ordered]@{"$base-Portable.exe"=$portable}
foreach ($name in @('README.md','docs/mark.svg','docs/workspace.png','docs/compare.png','docs/verification.md',
    'licenses/Candy-Eval-MIT.txt','licenses/Dubias-MIT.txt','licenses/React-MIT.txt','licenses/Tauri-MIT.txt','licenses/Lucide.txt')) {
    $members[$name] = Join-Path $root $name
}
$draft = Join-Path $scratch 'portable.zip'
$archive = [IO.Compression.ZipFile]::Open($draft,[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($item in $members.GetEnumerator()) {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$item.Value,$item.Key,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally { $archive.Dispose() }
Test-PelicanArchive $draft
$archive = [IO.Compression.ZipFile]::OpenRead($draft)
try {
    if ($archive.Entries.Count -ne $members.Count) {throw 'Unexpected archive entries.'}
    foreach ($item in $members.GetEnumerator()) {
        $stream = $archive.GetEntry($item.Key).Open()
        try { $hash = (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
        if ($hash -ne (Get-FileHash -LiteralPath $item.Value).Hash) {throw "ZIP member differs: $($item.Key)"}
    }
} finally { $archive.Dispose() }
Copy-Item -LiteralPath $draft -Destination $zip -Force
$hashes = foreach ($p in @($portable,$installer,$zip)) {
    "{0}  {1}" -f (Get-FileHash -LiteralPath $p).Hash.ToLowerInvariant(), [IO.Path]::GetFileName($p)
}
$hashes | Set-Content -LiteralPath (Join-Path $out 'SHA256SUMS.txt') -Encoding utf8NoBOM
$hashes
