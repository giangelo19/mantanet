<#
    make-wheelhouse.ps1

    Resolves the box image's web dependencies on THIS laptop and writes two things:

      wheelhouse\*.whl                 the wheels themselves, for an offline build
      inference\requirements-box.txt   pinned == versions with sha256 hashes

    WHY THIS RUNS ON THE LAPTOP. docs/guide.md section 4 records a contradiction: the docs
    and the project memory say cslab01 has no internet, yet
    `pip install --break-system-packages fastapi "uvicorn[standard]" python-multipart`
    worked inside the container on 2026-11-21. Resolving here settles it either way.
    Dockerfile.box can install from this wheelhouse with --no-index, or from a reachable
    index using the same pinned hashes, and the two produce byte-identical wheels.

    WHY HASHES. --require-hashes turns a resolver into a manifest: pip refuses anything
    it was not told to expect, including a dependency that quietly appeared in a new
    release. On a box whose GPU is shared with training runs, a surprise install is not
    a risk worth carrying for the convenience.

    WHY THE PYTHON TAG IS A PARAMETER AND NOT A GUESS. pydantic-core ships a compiled,
    version specific wheel (cp311-cp311-manylinux...), so the tag must match the
    container's interpreter. No document in this repo records the container's Python
    version; `scripts/box-check.sh` prints it. Until that has been run, 311 is a guess.
    A wrong tag fails loudly at build time with a hash or platform mismatch, which is
    the intended behaviour: it never installs something subtly wrong.

    Usage (PowerShell, from anywhere):
        powershell -File scripts\make-wheelhouse.ps1 -PyTag 311
        powershell -File scripts\make-wheelhouse.ps1 -PyTag 312 -Clean

    npm equivalent:
        npm run wheelhouse
#>
param(
    # The container's CPython tag, without the dot: 312 means Python 3.12.
    # box-check.sh reported 3.12.3 for cslab01 on 2026-11-28.
    [string]$PyTag = "312",
    # manylinux2014 is glibc 2.17, old enough for any CUDA base image in use.
    [string]$Platform = "manylinux2014_x86_64",
    # Packages the TRAINING IMAGE already provides. The resolve below runs WITH
    # dependencies, so these arrive as somebody's requirement (opencv needs numpy, for
    # one) and would be pinned into the manifest and then reinstalled over the versions
    # the acceptance test passed on. torch is the dangerous one: replacing the CUDA
    # build with a PyPI wheel breaks GPU access without any visible error.
    # Dropping them here is what keeps "install the web layer" from meaning
    # "quietly re-resolve the tensor stack".
    [string[]]$Exclude = @("numpy", "pillow", "torch", "torchvision"),
    # Wipe the output directory first, so a stale wheel from an earlier tag cannot
    # end up in the bundle and be picked by --find-links.
    [switch]$Clean
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root "wheelhouse"
$inFile = Join-Path $root "inference\requirements-box.in"
$txtFile = Join-Path $root "inference\requirements-box.txt"

if (-not (Test-Path $inFile)) {
    throw "Missing $inFile. That file is the source list; this script only pins it."
}
if ($PyTag -notmatch '^3\d{2}$') {
    throw "-PyTag should look like 311 or 312 (CPython 3.x, no dot). Got '$PyTag'."
}
$pyDotted = $PyTag.Substring(0, 1) + "." + $PyTag.Substring(1)

if ($Clean -and (Test-Path $outDir)) {
    Remove-Item -Recurse -Force $outDir
}
New-Item -ItemType Directory -Force $outDir | Out-Null

# Strip comments and blanks: pip would accept them, but they make the echoed
# package list below unreadable.
$wanted = Get-Content $inFile | ForEach-Object { $_.Trim() } |
    Where-Object { $_ -ne "" -and -not $_.StartsWith("#") }
if ($wanted.Count -eq 0) { throw "$inFile lists no packages." }

Write-Host ""
Write-Host "  resolving for    CPython $pyDotted / $Platform"
Write-Host "  requested        $($wanted -join ', ')"
Write-Host "  wheelhouse       $outDir"
Write-Host ""

# --only-binary=:all: is what lets --platform/--python-version/--abi be used at all:
# pip cannot build a source distribution for an interpreter it is not running.
# Dependencies ARE resolved here (unlike the --no-deps install in Dockerfile.box), so
# the wheelhouse holds the full closure and the generated txt is that closure pinned.
$pipArgs = @(
    "-I", "-m", "pip", "download",
    "--no-cache-dir",
    "--dest", $outDir,
    "--only-binary=:all:",
    "--platform", $Platform,
    "--python-version", $pyDotted,
    "--implementation", "cp",
    "--abi", "cp$PyTag"
) + $wanted

# pip writes progress to stderr, and in Windows PowerShell a native command's stderr
# is wrapped as an ErrorRecord that would trip $ErrorActionPreference = "Stop". Drop
# to Continue around the call and judge it by its exit code, which is the only
# trustworthy signal here.
$prev = $ErrorActionPreference
$ErrorActionPreference = "Continue"
& python @pipArgs
$code = $LASTEXITCODE
$ErrorActionPreference = $prev
if ($code -ne 0) {
    throw "pip download failed with exit code $code. Nothing was written to $txtFile."
}

$allWheels = Get-ChildItem -Path $outDir -Filter *.whl | Sort-Object Name
if ($allWheels.Count -eq 0) { throw "pip reported success but $outDir holds no wheels." }

# Drop the base-image packages before they reach either the manifest or the wheelhouse.
# Deleting the file matters as much as skipping the manifest line: Dockerfile.box installs
# with --find-links on this directory, and a stray numpy wheel sitting there is one
# mistyped flag away from being installed.
$norm = { param($n) $n.Replace("_", "-").ToLower() }
$excludeSet = @{}
foreach ($e in $Exclude) { $excludeSet[(& $norm $e)] = $true }

$wheels = @()
$dropped = @()
foreach ($w in $allWheels) {
    $dist = & $norm $w.Name.Split("-")[0]
    if ($excludeSet.ContainsKey($dist)) {
        $dropped += $w.Name
        Remove-Item -LiteralPath $w.FullName -Force
    } else {
        $wheels += $w
    }
}
if ($wheels.Count -eq 0) { throw "every resolved wheel was excluded; check -Exclude." }
if ($dropped.Count -gt 0) {
    Write-Host ""
    Write-Host "  excluded (the base image provides these):"
    foreach ($d in $dropped) { Write-Host "    $d" }
}

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("# GENERATED by scripts/make-wheelhouse.ps1. Do not hand edit.")
$lines.Add("# Source list: inference/requirements-box.in")
$lines.Add("# Target:      CPython $pyDotted, $Platform")
$lines.Add("# Generated:   $(Get-Date -Format 'yyyy-MM-dd')")
$lines.Add("#")
$lines.Add("# Installed by inference/Dockerfile.box with --no-deps --require-hashes, so pip")
$lines.Add("# installs exactly these and nothing else.")
$lines.Add("#")
$lines.Add("# Deliberately ABSENT, because the training image already provides them and")
$lines.Add("# reinstalling would move versions the acceptance test passed on:")
$lines.Add("#   " + (($Exclude | Sort-Object) -join ", "))
$lines.Add("# opencv-python-headless IS present: the base image ships no opencv, and")
$lines.Add("# adapter.py needs cv2. See requirements-box.in.")
$lines.Add("#")
$lines.Add("# If pip reports a hash mismatch on the box, the container's Python is not")
$lines.Add("# $pyDotted. Rerun make-wheelhouse.ps1 with the tag box-check.sh reported.")
$lines.Add("")

$manifest = New-Object System.Collections.Generic.List[string]
foreach ($w in $wheels) {
    # Wheel filenames are {dist}-{version}-{pytag}-{abi}-{platform}.whl, so the first
    # two hyphen-separated fields are the pin. pip normalises _ back to - itself.
    $parts = $w.Name.Split("-")
    if ($parts.Count -lt 3) { throw "Cannot parse a version out of wheel name $($w.Name)." }
    $dist = $parts[0].Replace("_", "-")
    $version = $parts[1]
    $sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $w.FullName).Hash.ToLower()
    $lines.Add("$dist==$version \")
    $lines.Add("    --hash=sha256:$sha")
    $manifest.Add(("    {0,-22} {1,-12} {2}" -f $dist, $version, $w.Name))
}

# NOT Set-Content -Encoding utf8: in Windows PowerShell 5.1 that writes a BOM, and a
# requirements file whose first byte is a BOM can be read as a package named "﻿#".
# UTF8Encoding($false) is UTF-8 with no BOM. LF endings too, since this file is read by
# pip inside a Linux container.
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($txtFile, ($lines -join "`n") + "`n", $utf8NoBom)

Write-Host ""
Write-Host "  pinned $($wheels.Count) wheels into inference\requirements-box.txt"
Write-Host ""
$manifest | ForEach-Object { Write-Host $_ }
Write-Host ""
$bytes = ($wheels | Measure-Object -Property Length -Sum).Sum
Write-Host ("  wheelhouse size  {0:N1} MB" -f ($bytes / 1MB))
Write-Host ""
Write-Host "  Next: npm run bundle   (which runs node scripts\make-bundle.mjs)"
Write-Host ""
