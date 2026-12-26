param(
    [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$bridgeRoot = Join-Path $projectRoot 'bridge'
$viewRoot = Join-Path $projectRoot 'view'
$pluginRoot = Join-Path $projectRoot 'plugin'
$outRoot = Join-Path $projectRoot 'out'

foreach ($sourceRoot in @($bridgeRoot, $viewRoot)) {
    if (-not $SkipInstall -and -not (Test-Path -LiteralPath (Join-Path $sourceRoot 'node_modules'))) {
        npm ci --prefix $sourceRoot
        if ($LASTEXITCODE -ne 0) { throw "Dependency install failed: $sourceRoot" }
    }
    npm run build --prefix $sourceRoot
    if ($LASTEXITCODE -ne 0) { throw "Build failed: $sourceRoot" }
}

$bridgeBundle = Join-Path $bridgeRoot 'dist/index.js'
$daemonBundle = Join-Path $bridgeRoot 'dist/daemon.js'
$knowledgeBundle = Join-Path $bridgeRoot 'dist/knowledge.js'
$viewBundle = Join-Path $viewRoot 'dist/mcp-app.html'
$knowledgeViewBundle = Join-Path $viewRoot 'dist/knowledge-app.html'
foreach ($artifact in @($bridgeBundle, $daemonBundle, $knowledgeBundle, $viewBundle, $knowledgeViewBundle)) {
    if (-not (Test-Path -LiteralPath $artifact)) { throw "Missing build artifact: $artifact" }
}
foreach ($page in @($viewBundle, $knowledgeViewBundle)) {
    $html = Get-Content -LiteralPath $page -Raw
    if ($html -match '<script[^>]+\bsrc\s*=' -or
        $html -match 'from["'']\./' -or
        $html -match '\bimport\s*["'']\./') {
        throw "MCP App HTML has an external JavaScript dependency: $page"
    }
}

$serverDir = Join-Path $pluginRoot 'server'
$pluginViewDir = Join-Path $pluginRoot 'view'
New-Item -ItemType Directory -Path $serverDir, $pluginViewDir -Force | Out-Null
$projectLicense = Join-Path $projectRoot 'LICENSE'
if (-not (Test-Path -LiteralPath $projectLicense -PathType Leaf)) { throw 'Missing project LICENSE' }
Copy-Item -LiteralPath $projectLicense -Destination (Join-Path $pluginRoot 'LICENSE') -Force
Copy-Item -LiteralPath $bridgeBundle -Destination (Join-Path $serverDir 'index.js') -Force
Copy-Item -LiteralPath $daemonBundle -Destination (Join-Path $serverDir 'daemon.js') -Force
Copy-Item -LiteralPath $knowledgeBundle -Destination (Join-Path $serverDir 'knowledge.js') -Force
Copy-Item -LiteralPath $viewBundle -Destination (Join-Path $pluginViewDir 'mcp-app.html') -Force
Copy-Item -LiteralPath $knowledgeViewBundle -Destination (Join-Path $pluginViewDir 'knowledge-app.html') -Force
$bridgeNotices = Join-Path $bridgeRoot 'THIRD_PARTY_NOTICES.md'
if (Test-Path -LiteralPath $bridgeNotices) {
    Copy-Item -LiteralPath $bridgeNotices -Destination (Join-Path $serverDir 'THIRD_PARTY_NOTICES.md') -Force
}
$bridgeLicenses = Join-Path $bridgeRoot 'licenses'
if (Test-Path -LiteralPath $bridgeLicenses) {
    Copy-Item -LiteralPath $bridgeLicenses -Destination $serverDir -Recurse -Force
}
$viewNotices = Join-Path $viewRoot 'THIRD_PARTY_NOTICES.md'
if (Test-Path -LiteralPath $viewNotices) {
    Copy-Item -LiteralPath $viewNotices -Destination (Join-Path $pluginViewDir 'THIRD_PARTY_NOTICES.md') -Force
}
$viewLicenses = Join-Path $viewRoot 'licenses'
if (Test-Path -LiteralPath $viewLicenses) {
    Copy-Item -LiteralPath $viewLicenses -Destination $pluginViewDir -Recurse -Force
}

$manifest = Join-Path $pluginRoot 'plugin.json'
$mcpConfig = Join-Path $pluginRoot 'mcp.json'
$pluginMeta = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
$serverMeta = Get-Content -LiteralPath $mcpConfig -Raw | ConvertFrom-Json
$versionSource = Get-Content -LiteralPath (Join-Path $bridgeRoot 'src/version.ts') -Raw
if ($versionSource -notmatch "PLUGIN_VERSION\s*=\s*'([^']+)'") {
    throw 'Bridge plugin version is missing'
}
if ($Matches[1] -ne $pluginMeta.version) {
    throw "Bridge version $($Matches[1]) does not match plugin manifest version $($pluginMeta.version)"
}
if ($pluginMeta.name -ne 'artex-codex') { throw 'Unexpected plugin name' }
if ($serverMeta.mcpServers.'artex-graph'.type -ne 'stdio') { throw 'Missing local MCP server' }
if ($serverMeta.mcpServers.'breakmyday-knowledge'.type -ne 'stdio') { throw 'Missing Knowledge MCP server' }
if (-not (Test-Path -LiteralPath (Join-Path $pluginRoot 'skills/artex-codex/SKILL.md'))) {
    throw 'Missing orchestration skill'
}
$requiredSkills = @(
    'api-pentesting-toolkit', 'bug-bounty-research',
    'bounty-agent-tool-boundaries', 'bounty-api-authorization',
    'bounty-chain-design', 'bounty-cve-analogies', 'bounty-cve-corpus-review',
    'bounty-oauth-boundaries', 'bounty-report-verification',
    'bounty-retrieval-boundaries', 'bounty-severity-sweeps',
    'bounty-variant-hunting', 'bounty-workflow-invariants'
)
foreach ($skill in $requiredSkills) {
    if (-not (Test-Path -LiteralPath (Join-Path $pluginRoot "skills/$skill/SKILL.md"))) {
        throw "Missing bundled research skill: $skill"
    }
}
$skillSourcePath = Join-Path $pluginRoot 'skills/SOURCE_MANIFEST.json'
if (-not (Test-Path -LiteralPath $skillSourcePath)) { throw 'Missing bundled skill source manifest' }

$toolCatalogPath = Join-Path $pluginRoot 'tools/catalog.json'
$toolSourcePath = Join-Path $pluginRoot 'tools/SOURCE_MANIFEST.json'
if (-not (Test-Path -LiteralPath $toolCatalogPath) -or -not (Test-Path -LiteralPath $toolSourcePath)) {
    throw 'Missing bundled tool catalog or source manifest'
}
$toolCatalog = Get-Content -LiteralPath $toolCatalogPath -Raw | ConvertFrom-Json
$toolSources = Get-Content -LiteralPath $toolSourcePath -Raw | ConvertFrom-Json
if ($toolCatalog.version -ne 1 -or @($toolCatalog.tools).Count -lt 7) {
    throw 'Bundled tool catalog is incomplete'
}
if ($toolSources.schema -ne 'breakmyday-bundled-tools/v2' -or @($toolSources.files).Count -lt 11) {
    throw 'Bundled tool package manifest is incomplete'
}
function Resolve-ContainedPath([string]$base, [string]$relative) {
    if ([IO.Path]::IsPathRooted($relative) -or $relative -match '^[A-Za-z]:' -or [string]::IsNullOrWhiteSpace($relative)) {
        throw "Invalid relative path: $relative"
    }
    $root = [IO.Path]::GetFullPath($base).TrimEnd('\', '/')
    $candidate = [IO.Path]::GetFullPath((Join-Path $root $relative))
    if (-not $candidate.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Path escapes root: $relative"
    }
    return $candidate
}
$skillSources = Get-Content -LiteralPath $skillSourcePath -Raw | ConvertFrom-Json
if ($skillSources.schema_version -ne 3) { throw 'Unsupported bundled skill manifest' }
foreach ($skill in @('artex-codex') + $requiredSkills) {
    $entries = @($skillSources.skills.$skill)
    if ($entries.Count -eq 0 -or @($entries | Where-Object { $_.path -eq 'SKILL.md' }).Count -ne 1) {
        throw "Missing skill manifest entry: $skill"
    }
    foreach ($entry in $entries) {
        $path = Resolve-ContainedPath (Join-Path $pluginRoot "skills/$skill") $entry.path
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing bundled skill file: $skill/$($entry.path)" }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ine $entry.sha256) {
            throw "Bundled skill drift: $skill/$($entry.path)"
        }
    }
}
foreach ($tool in $toolCatalog.tools) {
    $path = Resolve-ContainedPath $pluginRoot $tool.path
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing bundled tool: $($tool.path)" }
    $digest = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
    if ($digest -ine $tool.sha256) { throw "Bundled tool drift: $($tool.path)" }
}
foreach ($entry in $toolSources.files) {
    $package = Resolve-ContainedPath $pluginRoot $entry.package_path
    if (-not (Test-Path -LiteralPath $package -PathType Leaf)) { throw "Bundled tool missing: $($entry.package_path)" }
    if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ine $entry.package_sha256) {
        throw "Bundled tool package drift: $($entry.package_path)"
    }
}
$requiredLicenseFiles = @(
    'LICENSE',
    'server/THIRD_PARTY_NOTICES.md',
    'server/licenses/mcp-core-LICENSE.txt',
    'server/licenses/mcp-server-LICENSE.txt',
    'server/licenses/mcp-ext-apps-LICENSE.txt',
    'server/licenses/zod-LICENSE.txt',
    'view/THIRD_PARTY_NOTICES.md',
    'view/licenses/artex-web-LICENSE',
    'view/licenses/ext-apps-LICENSE',
    'view/licenses/mcp-client-LICENSE',
    'view/licenses/mcp-core-LICENSE',
    'view/licenses/standard-schema-LICENSE',
    'view/licenses/xyflow-react-LICENSE',
    'view/licenses/xyflow-system-LICENSE',
    'view/licenses/cytoscape-LICENSE',
    'view/licenses/lucide-react-LICENSE',
    'view/licenses/react-LICENSE',
    'view/licenses/react-dom-LICENSE',
    'view/licenses/zod-LICENSE',
    'view/licenses/tailwindcss-LICENSE',
    'tools/external-api-tools/UPSTREAM_LICENSE'
)
foreach ($licenseFile in $requiredLicenseFiles) {
    $path = Resolve-ContainedPath $pluginRoot $licenseFile
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing required notice or license: $licenseFile" }
}
if ((Get-Content -LiteralPath (Join-Path $pluginRoot 'tools/external-api-tools/UPSTREAM_LICENSE') -Raw) -notmatch 'Copyright \(c\) 2025 YogSec') {
    throw 'YogSec license attribution is missing'
}
if ((Get-Content -LiteralPath (Join-Path $pluginRoot 'view/THIRD_PARTY_NOTICES.md') -Raw) -notmatch 'ARTEX v0\.7\.1') {
    throw 'ARTEX graph attribution is missing'
}
$iconRelative = 'assets/brand/breakmyday-icon.png'
$iconPath = Resolve-ContainedPath $pluginRoot $iconRelative
if (-not (Test-Path -LiteralPath $iconPath -PathType Leaf)) { throw 'BreakMyDay icon is missing' }
if ((Get-Item -LiteralPath $iconPath).Length -gt 5MB) { throw 'BreakMyDay icon exceeds the package size limit' }
if ($pluginMeta.extensions.'com.openai'.interface.logo -ne "./$iconRelative" -or
    $pluginMeta.extensions.'com.openai'.interface.composerIcon -ne "./$iconRelative") {
    throw 'BreakMyDay icon references are missing from the manifest'
}

New-Item -ItemType Directory -Path $outRoot -Force | Out-Null
$archive = Join-Path $outRoot 'breakmyday.zip'
$stageRoot = Join-Path $outRoot ('stage-' + [guid]::NewGuid().ToString('N'))
$fullOut = [IO.Path]::GetFullPath($outRoot).TrimEnd('\', '/')
$fullStage = [IO.Path]::GetFullPath($stageRoot)
if (-not $fullStage.StartsWith($fullOut + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Invalid package staging path'
}
New-Item -ItemType Directory -Path $fullStage -Force | Out-Null
try {
    foreach ($file in Get-ChildItem -LiteralPath $pluginRoot -Recurse -File) {
        $relative = [IO.Path]::GetRelativePath($pluginRoot, $file.FullName).Replace('\', '/')
        if ($relative -notmatch '^(LICENSE|plugin\.json|mcp\.json|server/|view/|skills/|tools/|assets/brand/breakmyday-icon\.png$)') { continue }
        if ($relative -match '(^|/)(node_modules|credentials|evidence|__pycache__|\.env)(/|$)|\.pyc$|^assets/legacy/') { continue }
        $destination = Resolve-ContainedPath $fullStage $relative
        New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $destination -Force
    }
    Compress-Archive -Path (Join-Path $fullStage '*') -DestinationPath $archive -Force
} finally {
    if ((Test-Path -LiteralPath $fullStage) -and
        $fullStage.StartsWith($fullOut + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $fullStage -Recurse -Force
    }
}
Add-Type -AssemblyName System.IO.Compression
$zip = [System.IO.Compression.ZipFile]::OpenRead($archive)
try {
    $entries = @($zip.Entries | ForEach-Object FullName)
    foreach ($required in @('plugin.json', 'mcp.json', 'assets/brand/breakmyday-icon.png', 'server/index.js', 'server/daemon.js', 'server/knowledge.js', 'view/mcp-app.html', 'view/knowledge-app.html', 'skills/artex-codex/SKILL.md', 'skills/README.md', 'skills/SOURCE_MANIFEST.json', 'tools/catalog.json', 'tools/SOURCE_MANIFEST.json', 'tools/README.md')) {
        if ($required -notin $entries) { throw "Archive missing $required" }
    }
    foreach ($licenseFile in $requiredLicenseFiles) {
        if ($licenseFile -notin $entries) { throw "Archive missing notice or license: $licenseFile" }
    }
    foreach ($skill in $requiredSkills) {
        if ("skills/$skill/SKILL.md" -notin $entries) { throw "Archive missing bundled skill: $skill" }
    }
    foreach ($tool in $toolCatalog.tools) {
        if ($tool.path -notin $entries) { throw "Archive missing bundled tool: $($tool.path)" }
    }
    if (@($entries | Where-Object { $_ -match '(^|/)(node_modules|credentials|evidence|__pycache__|\.env)(/|$)|\.pyc$|^assets/(?!brand/breakmyday-icon\.png$)' }).Count -gt 0) {
        throw 'Archive contains a forbidden directory or secret file'
    }
} finally {
    $zip.Dispose()
}

$digest = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
Write-Output "Archive: $archive"
Write-Output "SHA-256: $digest"
