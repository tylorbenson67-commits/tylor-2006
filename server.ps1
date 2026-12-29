param(
  [int]$Port = 8080,
  [string]$Root = "",
  [string]$DataFile = "",
  [string]$Prefix = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Root)) {
  $Root = $PSScriptRoot
}
if ([string]::IsNullOrWhiteSpace($DataFile)) {
  $DataFile = Join-Path $PSScriptRoot "data\store.json"
}
if ([string]::IsNullOrWhiteSpace($Prefix)) {
  $Prefix = "http://localhost:$Port/"
}

$Root = [System.IO.Path]::GetFullPath($Root)
$DataFile = [System.IO.Path]::GetFullPath($DataFile)
$DataDirectory = Split-Path -Parent $DataFile
$UsersFile = Join-Path $DataDirectory "users.json"
$UploadDirectory = Join-Path $DataDirectory "uploads"
$script:SessionCookieName = "reviewhotspot_session"
$script:Sessions = @{}
$script:PendingRegistrations = @{}

function Initialize-Store {
  if (Test-Path -LiteralPath $DataFile) {
    return
  }

  $dataDirectory = Split-Path -Parent $DataFile
  if (-not (Test-Path -LiteralPath $dataDirectory)) {
    New-Item -ItemType Directory -Path $dataDirectory -Force | Out-Null
  }

  $seed = @{
    products = @(
      @{
        id = "product-1"
        name = "Everyday Coffee Grinder"
        description = "A compact grinder for fresh coffee at home."
        url = ""
        submittedBy = "Review Hotspots sample"
        date = "2026-01-18T00:00:00Z"
      },
      @{
        id = "product-2"
        name = "TrailPack Backpack"
        description = "A durable backpack designed for weekend walks and daily commutes."
        url = ""
        submittedBy = "Review Hotspots sample"
        date = "2026-01-12T00:00:00Z"
      },
      @{
        id = "product-3"
        name = "Desklight LED Lamp"
        description = "An adjustable desk lamp with warm and cool lighting modes."
        url = ""
        submittedBy = "Review Hotspots sample"
        date = "2026-01-05T00:00:00Z"
      }
    )
    reviews = @(
      @{
        id = "sample-1"
        productId = "product-1"
        name = "Maya R."
        rating = 5
        title = "Professional from start to finish"
        text = "The grinder is easy to use, consistent, and simple to clean. I would happily recommend it."
        recommended = $true
        date = "2026-01-18T00:00:00Z"
      },
      @{
        id = "sample-2"
        productId = "product-3"
        name = "Daniel K."
        rating = 5
        title = "A genuinely useful desk light"
        text = "The light is bright without being harsh, and the adjustable arm makes it easy to position."
        recommended = $true
        date = "2026-01-12T00:00:00Z"
      },
      @{
        id = "sample-3"
        productId = "product-1"
        name = "Priya S."
        rating = 4
        title = "Quick and consistent"
        text = "The grind is consistent and the controls are straightforward. It could hold a little more coffee."
        recommended = $true
        date = "2026-01-05T00:00:00Z"
      },
      @{
        id = "sample-4"
        productId = "product-2"
        name = "Marcus T."
        rating = 5
        title = "Knowledgeable and reliable"
        text = "The backpack feels sturdy, fits my laptop, and has held up well during daily use."
        recommended = $true
        date = "2025-12-28T00:00:00Z"
      },
      @{
        id = "sample-5"
        productId = "product-2"
        name = "Elena G."
        rating = 4
        title = "Comfortable for daily use"
        text = "The straps are comfortable and there is enough space for my essentials. The outside pocket could be larger."
        recommended = $true
        date = "2025-12-19T00:00:00Z"
      },
      @{
        id = "sample-6"
        productId = "product-3"
        name = "Jordan L."
        rating = 3
        title = "Good light, slower setup"
        text = "The lamp itself is good quality, but the initial setup took longer than expected."
        recommended = $false
        date = "2025-12-11T00:00:00Z"
      }
    )
  }

  $seed | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $DataFile -Encoding UTF8
}

function Read-Store {
  $json = Get-Content -LiteralPath $DataFile -Raw
  $store = $json | ConvertFrom-Json

  if ($null -eq $store.products) {
    $store | Add-Member -NotePropertyName products -NotePropertyValue @()
  }
  if ($null -eq $store.reviews) {
    $store | Add-Member -NotePropertyName reviews -NotePropertyValue @()
  }

  return $store
}

function Save-Store($store) {
  $temporaryFile = "$DataFile.tmp"
  $store | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $temporaryFile -Encoding UTF8
  Move-Item -LiteralPath $temporaryFile -Destination $DataFile -Force
}

function Send-Json($context, [int]$StatusCode, $body) {
  $json = $body | ConvertTo-Json -Depth 8 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $context.Response.StatusCode = $StatusCode
  $context.Response.ContentType = "application/json; charset=utf-8"
  $context.Response.ContentLength64 = $bytes.Length
  $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $context.Response.Close()
}

function Send-Error($context, [int]$StatusCode, [string]$Message) {
  Send-Json $context $StatusCode @{ error = $Message }
}

function Read-JsonBody($context) {
  if ($context.Request.ContentLength64 -gt 4194304) {
    throw "Request body is too large."
  }

  $reader = New-Object System.IO.StreamReader($context.Request.InputStream, $context.Request.ContentEncoding)
  $body = $reader.ReadToEnd()
  if ([string]::IsNullOrWhiteSpace($body)) {
    throw "Request body is required."
  }

  return $body | ConvertFrom-Json
}

function Test-HttpUrl([string]$Url) {
  if ([string]::IsNullOrWhiteSpace($Url)) {
    return $true
  }

  try {
    $uri = [System.Uri]$Url
    return ($uri.Scheme -eq "http" -or $uri.Scheme -eq "https")
  } catch {
    return $false
  }
}

function Normalize-Email([string]$Email) {
  if ($null -eq $Email) {
    return ""
  }
  return $Email.Trim().ToLowerInvariant()
}

function Test-Email([string]$Email) {
  return ($Email.Length -le 254 -and $Email -match '^[^\s@]+@[^\s@]+\.[^\s@]+$')
}

function Test-Adult([string]$BirthDate) {
  $date = [DateTime]::MinValue
  $valid = [DateTime]::TryParseExact(
    $BirthDate,
    'yyyy-MM-dd',
    [System.Globalization.CultureInfo]::InvariantCulture,
    [System.Globalization.DateTimeStyles]::None,
    [ref]$date
  )
  if (-not $valid) {
    return $false
  }
  return $date.AddYears(18).Date -le [DateTime]::UtcNow.Date
}

function New-VerificationCode {
  $bytes = New-RandomBytes 4
  $value = [BitConverter]::ToUInt32($bytes, 0)
  return ($value % 1000000).ToString("D6")
}

function New-VerificationCodeHash([string]$Email, [string]$Code, [string]$Salt) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes("$Salt`:$($Email.ToLowerInvariant()):$Code")
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    return [Convert]::ToBase64String($sha.ComputeHash($bytes))
  } finally {
    $sha.Dispose()
  }
}

function Send-VerificationEmail([string]$Email, [string]$Code, [string]$Username) {
  $smtpUser = if ($env:SMTP_USER) { $env:SMTP_USER } else { "reviewshotspots@gmail.com" }
  $smtpPassword = $env:SMTP_PASS
  if ([string]::IsNullOrWhiteSpace($smtpPassword)) {
    throw "Email verification is not configured. Set SMTP_PASS."
  }

  $smtpHost = if ($env:SMTP_HOST) { $env:SMTP_HOST } else { "smtp.gmail.com" }
  $smtpPort = if ($env:SMTP_PORT) { [int]$env:SMTP_PORT } else { 587 }
  $from = if ($env:SMTP_FROM) { $env:SMTP_FROM } else { $smtpUser }
  $message = New-Object System.Net.Mail.MailMessage
  $message.From = New-Object System.Net.Mail.MailAddress($from)
  $message.To.Add($Email)
  $message.Subject = "Verify your Review Hotspots email"
  $message.Body = "Hi $Username,`n`nYour Review Hotspots verification code is $Code. It expires in 15 minutes."
  $message.IsBodyHtml = $false
  $client = New-Object System.Net.Mail.SmtpClient($smtpHost, $smtpPort)
  $client.EnableSsl = $env:SMTP_SECURE -ne "false"
  $client.Credentials = New-Object System.Net.NetworkCredential($smtpUser, $smtpPassword)

  try {
    [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
    $client.Send($message)
  } finally {
    $client.Dispose()
    $message.Dispose()
  }
}

function ConvertFrom-ImageData([string]$ImageData) {
  if ([string]::IsNullOrWhiteSpace($ImageData)) {
    return $null
  }

  $match = [regex]::Match(
    $ImageData,
    '^data:(image/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$',
    [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
  )
  if (-not $match.Success) {
    throw "Picture must be a JPG, PNG, or WebP image."
  }

  try {
    $bytes = [Convert]::FromBase64String($match.Groups[2].Value)
  } catch {
    throw "Picture must be a valid JPG, PNG, or WebP image."
  }
  if ($bytes.Length -eq 0 -or $bytes.Length -gt 2097152) {
    throw "Picture must be 2 MB or smaller."
  }

  $extension = switch ($match.Groups[1].Value.ToLowerInvariant()) {
    "image/jpeg" { "jpg"; break }
    "image/png" { "png"; break }
    "image/webp" { "webp"; break }
  }
  return [PSCustomObject]@{ Bytes = $bytes; Extension = $extension }
}

function Save-Image($Image) {
  if ($null -eq $Image) {
    return ""
  }

  if (-not (Test-Path -LiteralPath $UploadDirectory)) {
    New-Item -ItemType Directory -Path $UploadDirectory -Force | Out-Null
  }
  $fileName = "image-$([Guid]::NewGuid().ToString()).$($Image.Extension)"
  $fullPath = Join-Path $UploadDirectory $fileName
  [System.IO.File]::WriteAllBytes($fullPath, $Image.Bytes)
  return "/uploads/$fileName"
}

function Initialize-Users {
  if (Test-Path -LiteralPath $UsersFile) {
    return
  }

  $usersDirectory = Split-Path -Parent $UsersFile
  if (-not (Test-Path -LiteralPath $usersDirectory)) {
    New-Item -ItemType Directory -Path $usersDirectory -Force | Out-Null
  }
  ConvertTo-Json -InputObject @() -Depth 5 | Set-Content -LiteralPath $UsersFile -Encoding UTF8
}

function Read-Users {
  Initialize-Users
  $json = Get-Content -LiteralPath $UsersFile -Raw
  if ([string]::IsNullOrWhiteSpace($json)) {
    return @()
  }
  $users = $json | ConvertFrom-Json
  return @($users)
}

function Save-Users($users) {
  $temporaryFile = "$UsersFile.tmp"
  ConvertTo-Json -InputObject @($users) -Depth 5 | Set-Content -LiteralPath $temporaryFile -Encoding UTF8
  Move-Item -LiteralPath $temporaryFile -Destination $UsersFile -Force
}

function New-RandomBytes([int]$Length) {
  $bytes = New-Object byte[] $Length
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
  } finally {
    $generator.Dispose()
  }
  return ,$bytes
}

function Convert-ToBase64Url([byte[]]$Bytes) {
  return [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function New-PasswordHash([string]$Password, [byte[]]$Salt, [int]$Iterations) {
  $derive = [System.Security.Cryptography.Rfc2898DeriveBytes]::new($Password, $Salt, $Iterations)
  try {
    return ,$derive.GetBytes(32)
  } finally {
    $derive.Dispose()
  }
}

function Test-Password($user, [string]$Password) {
  try {
    $salt = [Convert]::FromBase64String($user.passwordSalt)
    $expected = [Convert]::FromBase64String($user.passwordHash)
    $actual = New-PasswordHash $Password $salt $user.iterations
    if ($actual.Length -ne $expected.Length) {
      return $false
    }

    $difference = 0
    for ($index = 0; $index -lt $actual.Length; $index++) {
      $difference = $difference -bor ($actual[$index] -bxor $expected[$index])
    }
    return ($difference -eq 0)
  } catch {
    return $false
  }
}

function Get-UserByUsername([string]$Username) {
  $matches = @(Read-Users | Where-Object { $_.username -ieq $Username })
  if ($matches.Count -eq 0) {
    return $null
  }
  return $matches[0]
}

function Get-PublicUser($user) {
  if ($null -eq $user) {
    return $null
  }
  return [PSCustomObject]@{
    id = $user.id
    username = $user.username
  }
}

function Get-SessionToken($context) {
  $cookieHeader = $context.Request.Headers["Cookie"]
  if ([string]::IsNullOrWhiteSpace($cookieHeader)) {
    return $null
  }

  foreach ($part in $cookieHeader -split ';') {
    $pair = $part.Trim().Split('=')
    if ($pair.Count -ge 2 -and $pair[0] -eq $script:SessionCookieName) {
      return $pair[1]
    }
  }
  return $null
}

function Get-CurrentUser($context) {
  $token = Get-SessionToken $context
  if ([string]::IsNullOrWhiteSpace($token) -or -not $script:Sessions.ContainsKey($token)) {
    return $null
  }

  $session = $script:Sessions[$token]
  if ($session.expiresAt -lt [DateTime]::UtcNow) {
    $script:Sessions.Remove($token)
    return $null
  }

  $matches = @(Read-Users | Where-Object { $_.id -eq $session.userId })
  if ($matches.Count -eq 0) {
    return $null
  }
  return (Get-PublicUser $matches[0])
}

function New-Session($context, $user) {
  $oldToken = Get-SessionToken $context
  if (-not [string]::IsNullOrWhiteSpace($oldToken) -and $script:Sessions.ContainsKey($oldToken)) {
    $script:Sessions.Remove($oldToken)
  }

  $token = Convert-ToBase64Url (New-RandomBytes 32)
  $script:Sessions[$token] = @{
    userId = $user.id
    expiresAt = [DateTime]::UtcNow.AddDays(7)
  }

  $cookieValue = "$script:SessionCookieName=$token; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800"
  if ($context.Request.Url.Scheme -eq "https") {
    $cookieValue += "; Secure"
  }
  $context.Response.Headers.Add("Set-Cookie", $cookieValue)
}

function Clear-Session($context) {
  $token = Get-SessionToken $context
  if (-not [string]::IsNullOrWhiteSpace($token) -and $script:Sessions.ContainsKey($token)) {
    $script:Sessions.Remove($token)
  }
  $context.Response.Headers.Add("Set-Cookie", "$script:SessionCookieName=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0")
}

function Handle-AuthRegister($context) {
  $payload = Read-JsonBody $context
  $username = if ($null -eq $payload.username) { "" } else { ([string]$payload.username).Trim() }
  $password = if ($null -eq $payload.password) { "" } else { [string]$payload.password }
  $email = Normalize-Email $payload.email
  $birthDate = if ($null -eq $payload.birthDate) { "" } else { ([string]$payload.birthDate).Trim() }

  if ($username.Length -lt 3 -or $username.Length -gt 30 -or $username -notmatch '^[A-Za-z0-9._-]+$') {
    Send-Error $context 400 "Username must be 3-30 characters using letters, numbers, dots, dashes, or underscores."
    return
  }
  if ($password.Length -lt 8 -or $password.Length -gt 128 -or $password -cnotmatch '[A-Z]|[^A-Za-z0-9\s]') {
    Send-Error $context 400 "Password must be 8-128 characters and include a capital letter or symbol."
    return
  }
  if (-not (Test-Email $email)) {
    Send-Error $context 400 "Enter a valid email address."
    return
  }
  if (-not (Test-Adult $birthDate)) {
    Send-Error $context 400 "You must be 18 or older to create an account."
    return
  }
  if ($null -ne (Get-UserByUsername $username)) {
    Send-Error $context 409 "That username is already taken."
    return
  }
  $users = @(Read-Users)
  $emailExists = @($users | Where-Object { (Normalize-Email $_.email) -eq $email })
  if ($emailExists.Count -gt 0) {
    Send-Error $context 409 "That email address is already registered."
    return
  }
  if ($script:PendingRegistrations.ContainsKey($email)) {
    $pending = $script:PendingRegistrations[$email]
    if ($pending.expiresAt -gt [DateTime]::UtcNow) {
      Send-Error $context 409 "A verification is already pending for that email address."
      return
    }
    $script:PendingRegistrations.Remove($email)
  }

  $salt = New-RandomBytes 16
  $hash = New-PasswordHash $password $salt 100000
  $verificationSalt = Convert-ToBase64Url (New-RandomBytes 16)
  $code = New-VerificationCode
  $user = [PSCustomObject]@{
    id = "user-$([Guid]::NewGuid().ToString())"
    username = $username
    email = $email
    emailVerified = $false
    ageVerified = $true
    passwordSalt = [Convert]::ToBase64String($salt)
    passwordHash = [Convert]::ToBase64String($hash)
    iterations = 100000
    createdAt = [DateTime]::UtcNow.ToString("o")
  }
  $script:PendingRegistrations[$email] = @{
    user = $user
    codeHash = (New-VerificationCodeHash $email $code $verificationSalt)
    salt = $verificationSalt
    expiresAt = [DateTime]::UtcNow.AddMinutes(15)
  }

  try {
    Send-VerificationEmail $email $code $username
  } catch {
    $script:PendingRegistrations.Remove($email)
    Send-Error $context 502 "Could not send verification email: $($_.Exception.Message)"
    return
  }
  Send-Json $context 200 @{ pending = $true; email = $email }
}

function Handle-AuthVerifyEmail($context) {
  $payload = Read-JsonBody $context
  $email = Normalize-Email $payload.email
  $code = if ($null -eq $payload.code) { "" } else { ([string]$payload.code).Trim() }
  if (-not $script:PendingRegistrations.ContainsKey($email)) {
    Send-Error $context 400 "Verification is invalid or has expired. Please register again."
    return
  }

  $pending = $script:PendingRegistrations[$email]
  if ($pending.expiresAt -lt [DateTime]::UtcNow) {
    $script:PendingRegistrations.Remove($email)
    Send-Error $context 400 "Verification is invalid or has expired. Please register again."
    return
  }
  $actualHash = New-VerificationCodeHash $email $code $pending.salt
  if ($actualHash -cne $pending.codeHash) {
    Send-Error $context 400 "Invalid verification code."
    return
  }

  $users = @(Read-Users)
  if (@($users | Where-Object { $_.username -ieq $pending.user.username }).Count -gt 0) {
    Send-Error $context 409 "That username is already taken."
    return
  }
  if (@($users | Where-Object { (Normalize-Email $_.email) -eq $email }).Count -gt 0) {
    Send-Error $context 409 "That email address is already registered."
    return
  }

  $pending.user.emailVerified = $true
  $users += $pending.user
  Save-Users $users
  $script:PendingRegistrations.Remove($email)
  $user = $pending.user
  New-Session $context $user
  Send-Json $context 200 @{ user = $(Get-PublicUser $user) }
}

function Handle-AuthLogin($context) {
  $payload = Read-JsonBody $context
  $username = if ($null -eq $payload.username) { "" } else { ([string]$payload.username).Trim() }
  $password = if ($null -eq $payload.password) { "" } else { [string]$payload.password }
  $user = Get-UserByUsername $username

  if ($null -eq $user -or -not (Test-Password $user $password)) {
    Send-Error $context 401 "Invalid username or password."
    return
  }

  New-Session $context $user
  Send-Json $context 200 @{ user = $(Get-PublicUser $user) }
}

function Handle-ProductPost($context, $store) {
  $user = Get-CurrentUser $context
  if ($null -eq $user) {
    Send-Error $context 401 "You must log in to post."
    return
  }

  $payload = Read-JsonBody $context
  $name = if ($null -eq $payload.name) { "" } else { ([string]$payload.name).Trim() }
  $description = if ($null -eq $payload.description) { "" } else { ([string]$payload.description).Trim() }
  $url = if ($null -eq $payload.url) { "" } else { ([string]$payload.url).Trim() }
  $category = if ($null -eq $payload.category -or [string]::IsNullOrWhiteSpace([string]$payload.category)) { "other" } else { ([string]$payload.category).Trim().ToLowerInvariant() }
  $location = if ($null -eq $payload.location) { "" } else { ([string]$payload.location).Trim() }
  $imageData = if ($null -eq $payload.image) { "" } else { [string]$payload.image }
  $submittedBy = $user.username

  if ($name.Length -eq 0 -or $name.Length -gt 100) {
    Send-Error $context 400 "Name is required and must be 100 characters or fewer."
    return
  }
  if ($description.Length -eq 0 -or $description.Length -gt 500) {
    Send-Error $context 400 "Description is required and must be 500 characters or fewer."
    return
  }
  if (-not (Test-HttpUrl $url) -or $url.Length -gt 200) {
    Send-Error $context 400 "Link must be a valid http or https address."
    return
  }
  if ($category -notin @("place", "product", "service", "other")) {
    Send-Error $context 400 "Choose a valid submission type."
    return
  }
  if ($location.Length -gt 200) {
    Send-Error $context 400 "Location must be 200 characters or fewer."
    return
  }

  $duplicate = @($store.products | Where-Object { $_.name -ieq $name })
  if ($duplicate.Count -gt 0) {
    Send-Error $context 409 "Something with this name already exists."
    return
  }

  $image = ConvertFrom-ImageData $imageData
  $imagePath = Save-Image $image
  $product = [PSCustomObject]@{
    id = "product-$([Guid]::NewGuid().ToString())"
    name = $name
    description = $description
    url = $url
    category = $category
    location = $location
    submittedBy = $submittedBy
    image = $imagePath
    date = [DateTime]::UtcNow.ToString("o")
  }

  $products = @($store.products)
  $products += $product
  $store.products = $products
  Save-Store $store
  Send-Json $context 201 @{ product = $product }
}

function Handle-ReviewPost($context, $store) {
  $user = Get-CurrentUser $context
  if ($null -eq $user) {
    Send-Error $context 401 "You must log in to post a review."
    return
  }

  $payload = Read-JsonBody $context
  $name = $user.username
  $productId = if ($null -eq $payload.productId) { "" } else { ([string]$payload.productId).Trim() }
  $productName = if ($null -eq $payload.productName) { "" } else { ([string]$payload.productName).Trim() }
  $title = if ($null -eq $payload.title) { "" } else { ([string]$payload.title).Trim() }
  $text = if ($null -eq $payload.text) { "" } else { ([string]$payload.text).Trim() }
  $location = if ($null -eq $payload.location) { "" } else { ([string]$payload.location).Trim() }
  $imageData = if ($null -eq $payload.image) { "" } else { [string]$payload.image }
  $rating = 0
  $recommended = $false

  if (-not [int]::TryParse([string]$payload.rating, [ref]$rating)) {
    Send-Error $context 400 "Rating must be a whole number from 1 to 5."
    return
  }
  if ($rating -lt 1 -or $rating -gt 5) {
    Send-Error $context 400 "Rating must be a whole number from 1 to 5."
    return
  }
  if ($payload.recommended -is [bool]) {
    $recommended = $payload.recommended
  } elseif ($payload.recommended -is [string]) {
    $recommended = $payload.recommended.Trim().ToLowerInvariant() -eq "true"
  }

  $product = @()
  if ($productId.Length -gt 0) {
    $product = @($store.products | Where-Object { $_.id -eq $productId })
    if ($product.Count -eq 0) {
      Send-Error $context 400 "The selected item does not exist."
      return
    }
  } elseif ($productName.Length -gt 0) {
    $product = @($store.products | Where-Object { $_.name -ieq $productName })
  }

  if ($product.Count -gt 0) {
    $productId = $product[0].id
    $productName = $product[0].name
  }
  if ($productName.Length -eq 0 -or $productName.Length -gt 100) {
    Send-Error $context 400 "Name is required and must be 100 characters or fewer."
    return
  }
  if ($title.Length -eq 0 -or $title.Length -gt 80) {
    Send-Error $context 400 "Review headline is required and must be 80 characters or fewer."
    return
  }
  if ($text.Length -lt 20 -or $text.Length -gt 500) {
    Send-Error $context 400 "Review must be between 20 and 500 characters."
    return
  }
  if ($location.Length -gt 200) {
    Send-Error $context 400 "Location must be 200 characters or fewer."
    return
  }

  $image = ConvertFrom-ImageData $imageData
  $imagePath = Save-Image $image
  $review = [PSCustomObject]@{
    id = "review-$([Guid]::NewGuid().ToString())"
    productId = $productId
    productName = $productName
    name = $name
    rating = $rating
    title = $title
    text = $text
    location = $location
    recommended = $recommended
    image = $imagePath
    date = [DateTime]::UtcNow.ToString("o")
  }

  $reviews = @($store.reviews)
  $reviews += $review
  $store.reviews = $reviews
  Save-Store $store
  Send-Json $context 201 @{ review = $review }
}

function Send-Upload($context) {
  $path = $context.Request.Url.AbsolutePath
  $match = [regex]::Match($path, '^/uploads/([A-Za-z0-9-]+\.(?:jpg|png|webp))$', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
  if (-not $match.Success) {
    Send-Error $context 404 "Not found."
    return
  }

  $fileName = $match.Groups[1].Value
  $fullPath = Join-Path $UploadDirectory $fileName
  if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
    Send-Error $context 404 "Not found."
    return
  }

  $extension = [System.IO.Path]::GetExtension($fileName).TrimStart('.').ToLowerInvariant()
  $contentType = if ($extension -eq "jpg") { "image/jpeg" } else { "image/$extension" }
  $bytes = [System.IO.File]::ReadAllBytes($fullPath)
  $context.Response.StatusCode = 200
  $context.Response.ContentType = $contentType
  $context.Response.ContentLength64 = $bytes.Length
  $context.Response.Headers.Add("Cache-Control", "public, max-age=31536000, immutable")
  $context.Response.Headers.Add("X-Content-Type-Options", "nosniff")
  $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $context.Response.Close()
}

function Send-StaticFile($context) {
  $staticFiles = @{
    "/" = @{ file = "index.html"; type = "text/html; charset=utf-8" }
    "/index.html" = @{ file = "index.html"; type = "text/html; charset=utf-8" }
    "/style.css" = @{ file = "style.css"; type = "text/css; charset=utf-8" }
    "/script.js" = @{ file = "script.js"; type = "application/javascript; charset=utf-8" }
    "/register.html" = @{ file = "register.html"; type = "text/html; charset=utf-8" }
    "/register.js" = @{ file = "register.js"; type = "application/javascript; charset=utf-8" }
  }

  $path = $context.Request.Url.AbsolutePath
  if (-not $staticFiles.ContainsKey($path)) {
    Send-Error $context 404 "Not found."
    return
  }

  $file = $staticFiles[$path]
  $fullPath = Join-Path $Root $file.file
  if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
    Send-Error $context 404 "Not found."
    return
  }

  $bytes = [System.IO.File]::ReadAllBytes($fullPath)
  $context.Response.StatusCode = 200
  $context.Response.ContentType = $file.type
  $context.Response.ContentLength64 = $bytes.Length
  $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $context.Response.Close()
}

function Handle-Request($context) {
  $path = $context.Request.Url.AbsolutePath
  $method = $context.Request.HttpMethod.ToUpperInvariant()

  if ($path -eq "/api/auth/register" -and $method -eq "POST") {
    Handle-AuthRegister $context
    return
  }
  if ($path -eq "/api/auth/verify-email" -and $method -eq "POST") {
    Handle-AuthVerifyEmail $context
    return
  }
  if ($path -eq "/api/auth/login" -and $method -eq "POST") {
    Handle-AuthLogin $context
    return
  }
  if ($path -eq "/api/auth/logout" -and $method -eq "POST") {
    Clear-Session $context
    Send-Json $context 200 @{ success = $true }
    return
  }
  if ($path -eq "/api/auth/me" -and $method -eq "GET") {
    Send-Json $context 200 @{ user = $(Get-CurrentUser $context) }
    return
  }
  if ($path.StartsWith("/api/auth/")) {
    Send-Error $context 404 "Auth endpoint not found."
    return
  }

  if ($path -eq "/api/state" -and $method -eq "GET") {
    $store = Read-Store
    Send-Json $context 200 @{ products = @($store.products); reviews = @($store.reviews); user = $(Get-CurrentUser $context) }
    return
  }

  if ($path -eq "/api/products") {
    if ($method -eq "GET") {
      $store = Read-Store
      Send-Json $context 200 @{ products = @($store.products) }
      return
    }
    if ($method -eq "POST") {
      $store = Read-Store
      Handle-ProductPost $context $store
      return
    }
    Send-Error $context 405 "Method not allowed."
    return
  }

  if ($path -eq "/api/reviews") {
    if ($method -eq "GET") {
      $store = Read-Store
      Send-Json $context 200 @{ reviews = @($store.reviews) }
      return
    }
    if ($method -eq "POST") {
      $store = Read-Store
      Handle-ReviewPost $context $store
      return
    }
    Send-Error $context 405 "Method not allowed."
    return
  }

  if ($path.StartsWith("/api/")) {
    Send-Error $context 404 "API endpoint not found."
    return
  }

  if ($path.StartsWith("/uploads/")) {
    if ($method -ne "GET") {
      Send-Error $context 405 "Method not allowed."
      return
    }
    Send-Upload $context
    return
  }

  if ($method -ne "GET") {
    Send-Error $context 405 "Method not allowed."
    return
  }

  Send-StaticFile $context
}

Initialize-Store
Initialize-Users

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Prefix)

try {
  $listener.Start()
} catch {
  Write-Error "Could not start the server at $Prefix. $($_.Exception.Message)"
  exit 1
}

Write-Host "Review Hotspots is running at $Prefix"
Write-Host "Shared data file: $DataFile"
Write-Host "Press Ctrl+C to stop the server."

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
      Handle-Request $context
    } catch {
      Write-Host "Request error: $($_.Exception.Message)"
      try {
        Send-Error $context 400 $($_.Exception.Message)
      } catch {
      }
    }
  }
} finally {
  if ($listener.IsListening) {
    $listener.Stop()
  }
  $listener.Close()
}
