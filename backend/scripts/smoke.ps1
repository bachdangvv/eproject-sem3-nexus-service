# Run with Windows PowerShell 5.1 or PowerShell 7 after dotnet build. Each run uses its own SQLite database.
param([int]$Port = 5179)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$project = Split-Path -Parent $PSScriptRoot
$data = Join-Path $project ('data/smoke-' + [Guid]::NewGuid().ToString('N'))
New-Item -Path $data -ItemType Directory | Out-Null
$dll = Join-Path $project 'Nexus.Api/bin/Debug/net10.0/Nexus.Api.dll'
$dotnet = if (Test-Path "$env:USERPROFILE\.dotnet\dotnet.exe") { "$env:USERPROFILE\.dotnet\dotnet.exe" } else { 'dotnet' }
$origin = "http://127.0.0.1:$Port"
$previousConnection = $env:ConnectionStrings__Demo
$previousEventLogLevel = $env:Logging__EventLog__LogLevel__Default
$server = $null
$server2 = $null
$data2 = $null
$server3 = $null
$data3 = $null
$passed = $false

function Check($condition, [string]$label) {
    if (!$condition) { throw "FAIL $label" }
    Write-Host "PASS $label"
}

function Assert-PortFree([int]$targetPort) {
    $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    $inUse = @($listeners | Where-Object { $_.Port -eq $targetPort })
    if ($inUse.Count -gt 0) {
        throw "Port $targetPort is already in use by another process; pass a free -Port to avoid probing the wrong server."
    }
}

function Remove-SmokeData([string]$path) {
    if (!$path -or !(Test-Path -LiteralPath $path)) { return }
    $resolved = (Resolve-Path -LiteralPath $path).ProviderPath
    $expectedParent = [IO.Path]::GetFullPath((Join-Path $project 'data'))
    if ([IO.Path]::GetDirectoryName($resolved) -ne $expectedParent -or
        [IO.Path]::GetFileName($resolved) -notmatch '^smoke-[a-f0-9]{32}$') {
        throw "Refusing to remove data outside the isolated smoke directory: $resolved"
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
}

function Call($client, [string]$path, [string]$method = 'GET', $body = $null, [int]$expected = 200) {
    if ($method -eq 'POST' -and $path -match '/payments?$') {
        if ($null -eq $body) { $body = @{} }
        if (-not $body.ContainsKey('operationId')) { $body.operationId = [Guid]::NewGuid().ToString() }
    }
    $parameters = @{
        Uri = "$origin/api$path"
        Method = $method
        WebSession = $client.Cookies
        TimeoutSec = 15
        UseBasicParsing = $true
    }
    if ($method -ne 'GET' -and $client.Token) {
        $parameters.Headers = @{ 'X-CSRF-Token' = $client.Token }
    }
    if ($null -ne $body) {
        $parameters.ContentType = 'application/json; charset=utf-8'
        $parameters.Body = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $body -Compress))
    }
    $content = $null
    $statusCode = 0
    try {
        $result = Invoke-WebRequest @parameters
        $content = $result.Content
        $statusCode = [int]$result.StatusCode
    } catch {
        $response = $_.Exception.Response
        if ($null -ne $response) {
            $statusCode = [int]$response.StatusCode
            if ($response.PSObject.Properties['Content'] -and $null -ne $response.Content) {
                $content = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            } else {
                $stream = $response.GetResponseStream()
                if ($null -ne $stream) {
                    $reader = New-Object System.IO.StreamReader($stream)
                    $content = $reader.ReadToEnd()
                }
            }
        } else { throw }
    }
    if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
    if ($statusCode -ne $expected) {
        throw "$method $path returned $statusCode, expected $expected. $content"
    }
    if ($content) {
        $parsed = ConvertFrom-Json -InputObject $content
        if ($null -ne $parsed -and $parsed.PSObject.Properties['value']) {
            return $parsed.value
        }
        return $parsed
    }
}

function SignIn([string]$role, [string]$username = "$($role.ToLowerInvariant()).demo", [string]$password = 'Nexus-Demo-2026!') {
    $client = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $client.Token = (Call $client '/session').csrfToken
    Call $client '/login' 'POST' @{username=$username;password=$password} 204
    $session = Call $client '/session'
    Check ($session.role -eq $role) "login $role"
    $client.Token = $session.csrfToken
    return $client
}

function Advance-ToSurveyApproved([string]$code, [Nullable[bool]]$landlineFeasible = $null) {
    $deposit = Call $retail "/deposits/$code"
    $amount = [decimal]$deposit.remainingToCollect
    $method = if ($amount -eq 0) { 'Waiver' } else { 'Cash' }
    $null = Call $retail "/orders/$code/initial-payment" 'POST' @{
        amount = $amount
        operationId = "smoke-s1-$([Guid]::NewGuid().ToString('N').Substring(0, 16))"
        method = $method
        reference = "SMOKE-DEP-$code"
        note = 'Smoke Stage 1 deposit submission'
    }
    $null = Call $billing "/orders/$code/initial-payment/confirm" 'POST' @{ note = 'Smoke Stage 1 Billing confirm' }
    $surveyBody = @{
        distanceMeters = 120
        distanceOk = $true
        serverAvailable = $true
        proposedEquipmentFee = 0
        proposedInstallationFee = 0
        siteNotes = 'Smoke field survey OK'
    }
    if ($null -ne $landlineFeasible) { $surveyBody.landlineFeasible = [bool]$landlineFeasible }
    $null = Call $technical "/orders/$code/survey-report" 'POST' $surveyBody 201
    return Call $techLead "/orders/$code/survey-report/review" 'POST' @{
        decision = 'Approved'
        approvedEquipmentFee = 0
        approvedInstallationFee = 0
        reviewNote = 'Smoke TechLead survey approved'
    }
}

function Complete-FromFinalBilling([string]$code, [Nullable[int]]$productId = $null, [string]$serialNumber = $null, [Nullable[int]]$equipmentQuantity = $null) {
    $null = Call $billing "/orders/$code/final-payment/confirm" 'POST' @{ note = 'Smoke Stage 2 $0 confirm' }
    $installBody = @{
        signalTestPassed = $true
        measuredSpeedKbps = 128
        signalNote = 'Smoke signal OK'
        customerRepresentative = 'Smoke Rep'
        customerAccepted = $true
        handoverNote = 'Smoke handover complete'
    }
    if ($null -ne $productId) { $installBody.assignedProductId = [int]$productId }
    if ($serialNumber) { $installBody.serialNumber = $serialNumber }
    if ($null -ne $equipmentQuantity) { $installBody.equipmentQuantity = [int]$equipmentQuantity }
    $null = Call $technical "/orders/$code/installation-report" 'POST' $installBody 201
    $activated = Call $techLead "/orders/$code/installation-report/review" 'POST' @{
        decision = 'Approved'
        reviewNote = 'Smoke TechLead activation'
    }
    return $activated.order
}

function Complete-WorkflowOrder([string]$code, [Nullable[int]]$productId = $null, [string]$serialNumber = $null, [Nullable[int]]$equipmentQuantity = $null, [Nullable[bool]]$landlineFeasible = $null) {
    $null = Advance-ToSurveyApproved $code $landlineFeasible
    return Complete-FromFinalBilling $code $productId $serialNumber $equipmentQuantity
}

try {
    Assert-PortFree $Port
    Assert-PortFree ($Port + 1)
    Assert-PortFree ($Port + 2)
    # Keep test logs in the isolated files; Windows Event Log can require elevated OS permissions.
    $env:Logging__EventLog__LogLevel__Default = 'None'
    $env:ConnectionStrings__Demo = "Data Source=$(Join-Path $data 'smoke.db');Foreign Keys=True"
    $server = Start-Process -FilePath $dotnet -ArgumentList @("`"$dll`"", '--demo', '--urls', $origin) `
        -WorkingDirectory (Join-Path $project 'Nexus.Api') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $data 'server.log') -RedirectStandardError (Join-Path $data 'error.log')
    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($server.HasExited) { throw "Server exited. See $data." }
        try {
            $response = Invoke-WebRequest "$origin/api/session" -TimeoutSec 1 -UseBasicParsing
            if ($response.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Milliseconds 400 }
    }
    Check $ready 'fresh migration and seed'
    $health = Invoke-WebRequest "$origin/healthz" -TimeoutSec 5 -UseBasicParsing
    Check ($health.StatusCode -eq 200) 'unauthenticated /healthz returns 200'
    $guest = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $null = Call $guest '/customers' 'GET' $null 401
    $null = Call $guest '/login' 'POST' @{username='retail.demo';password='Nexus-Demo-2026!'} 400
    Check $true 'unauthenticated access and missing CSRF rejected'
    $guest.Token = (Call $guest '/session').csrfToken
    $null = Call $guest '/login' 'POST' @{username='retail.demo';password='incorrect'} 401
    Check $true 'invalid credentials rejected'

    $admin = SignIn 'Admin'
    $retail = SignIn 'Retail'
    $technical = SignIn 'Technical'
    $techLead = SignIn 'TechLead'
    $billing = SignIn 'Billing'
    $employees = @(Call $admin '/employees')
    Check ($employees.Count -eq 6 -and (@($employees | Where-Object { $_.username -eq 'customer.demo' -and $_.role -eq 'Customer' -and $_.customerId -eq 1 }).Count -eq 1) -and (@($employees | Where-Object { $_.username -eq 'techlead.demo' -and $_.role -eq 'TechLead' }).Count -eq 1)) 'admin employee list includes seeded techlead.demo and customer.demo'
    $adminRecord = @($employees | Where-Object username -eq 'admin.demo')[0]
    $createdEmployee = Call $admin '/employees' 'POST' @{username='retail.extra';displayName='Retail Extra';role='Retail';password='Nexus-New-2026!'} 201
    Check ($createdEmployee.role -eq 'Retail' -and $createdEmployee.active -eq $true -and !$createdEmployee.passwordHash) 'admin employee creation'
    $updatedEmployee = Call $admin "/employees/$($createdEmployee.id)" 'PUT' @{displayName='Retail Extra Updated';role='Retail'}
    Check ($updatedEmployee.displayName -eq 'Retail Extra Updated') 'admin employee update'
    $createdSession = SignIn 'Retail' 'retail.extra' 'Nexus-New-2026!'
    $null = Call $createdSession '/logout' 'POST' $null 204
    $null = Call $createdSession '/orders' 'GET' $null 401
    $deactivatedEmployee = Call $admin "/employees/$($createdEmployee.id)" 'DELETE' $null 200
    Check ($deactivatedEmployee.active -eq $false) 'admin employee soft deactivation'
    $null = Call $guest '/login' 'POST' @{username='retail.extra';password='Nexus-New-2026!'} 401
    $null = Call $admin "/employees/$($adminRecord.id)" 'DELETE' $null 409
    Check $true 'deactivated employee login rejected and self-deactivation guarded'
    $null = Call $retail '/employees' 'GET' $null 403
    $null = Call $billing '/orders' 'GET' $null 403
    $null = Call $technical '/requests' 'POST' @{customerId=1;planId=1;hasNexusLandline=$false} 403
    Check $true 'role restrictions'

    $null = Call $retail '/orders/B9999999999' 'GET' $null 404
    $null = Call $retail '/orders?code=invalid' 'GET' $null 400
    $null = Call $retail '/requests/2147483647/confirm' 'POST' $null 404
    Check $true 'application errors map to HTTP 400 and 404'

    $plan = Call $admin '/plans' 'POST' @{name='Temporary Plan';type='B';description='Smoke';price=19.99;active=$true} 201
    $changedPlan = Call $admin "/plans/$($plan.id)" 'PUT' @{name='Updated Plan';type='B';description='Smoke';price=20;active=$true}
    Check ($changedPlan.name -eq 'Updated Plan' -and $changedPlan.validityMonths -eq 1) 'service plan create and edit'
    $null = Call $admin '/plans' 'POST' @{name='Invalid Validity';type='B';description='Smoke';price=20;active=$true;validityMonths=2} 400
    $landlineTariffPlan = Call $admin '/plans' 'POST' @{name='Smoke STD Landline';type='T';description='STD test';price=125;active=$true;localCallRate=0.70;stdCallRate=2.25;mobileMsgRate=1.00} 201
    Check ($landlineTariffPlan.localCallRate -eq 0.70 -and $landlineTariffPlan.stdCallRate -eq 2.25 -and $landlineTariffPlan.mobileMsgRate -eq 1.00) 'landline plan per-minute call tariff rates persisted'
    $updatedCity = Call $admin '/cities/101' 'PUT' @{name='City 101 Central'}
    Check ($updatedCity.name -eq 'City 101 Central') 'admin city name update'
    $null = Call $admin "/plans/$($plan.id)" 'DELETE' $null 204
    Check (!(Call $retail '/plans' | Where-Object id -eq $plan.id)) 'inactive plan excluded from Retail'
    $publicPlans = @(Call $guest '/public/plans')
    Check ($publicPlans.Count -ge 18 -and !($publicPlans | Where-Object id -eq $plan.id)) 'public plans endpoint returns active catalog anonymously'
    $null = Call $guest '/public/track/order/B0000000001' 'GET' $null 404
    $null = Call $guest '/public/track/account/B101000000000001' 'GET' $null 404
    Check $true 'removed /public/track/* endpoints return 404'
    $null = Call $technical '/products' 'POST' @{name='Temporary modem';description='Smoke';active=$true;quantityInStock=1;replacementPrice=40} 403
    $product = Call $admin '/products' 'POST' @{name='Temporary modem';description='Smoke';active=$true;quantityInStock=1;replacementPrice=40} 201
    $null = Call $technical "/products/$($product.id)" 'PUT' @{name='Updated modem';description='Smoke';active=$true;quantityInStock=1;replacementPrice=45} 403
    $product = Call $admin "/products/$($product.id)" 'PUT' @{name='Updated modem';description='Smoke';active=$true;quantityInStock=1;replacementPrice=45}
    Check (@(Call $technical '/products' | Where-Object id -eq $product.id).Count -eq 1) 'technical can read products but cannot create or edit catalog'
    $null = Call $technical "/products/$($product.id)" 'DELETE' $null 403
    $null = Call $admin "/products/$($product.id)" 'DELETE' $null 204
    Check ((Call $admin '/products' | Where-Object id -eq $product.id).active -eq $false) 'product create, edit and archive are admin-only'

    $customerName = "$([char]0x004E)$([char]0x0067)$([char]0x0075)$([char]0x0079)$([char]0x1EC5)$([char]0x006E) $([char]0x0056)$([char]0x0103)$([char]0x006E) A"
    $customerPayload = @{name=$customerName;phone='0900000001';address='10 Nexus Street';cityCode='101';taxId='0101234567';email='a@example.vn';contactPerson='Nguyen Van A';customerType='Corporate'}
    $invalidCustomer = $customerPayload.Clone()
    $invalidCustomer.phone = 'invalid'
    $null = Call $retail '/customers' 'POST' $invalidCustomer 400
    $customer = Call $retail '/customers' 'POST' $customerPayload 201
    Check ($customer.taxId -eq '0101234567' -and $customer.email -eq 'a@example.vn' -and $customer.contactPerson -eq 'Nguyen Van A') 'customer Review 1 profile fields persisted'
    $customerPayload.address = '12 Nexus Street'
    $customer = Call $retail "/customers/$($customer.id)" 'PUT' $customerPayload
    $byCode = @(Call $retail "/customers?q=$($customer.code)")
    $searchTerm = "$([char]0x004E)$([char]0x0047)$([char]0x0055)$([char]0x0059)$([char]0x1EC4)$([char]0x004E)"
    $byName = @(Call $retail ("/customers?q=" + [uri]::EscapeDataString($searchTerm)))
    Check ($byCode[0].address -eq '12 Nexus Street' -and $byName[0].code -eq $customer.code) 'customer validation, create, edit and search'
    $plans = Call $retail '/plans'
    Check (@($plans).Count -ge 18) 'canonical specification tariff plans seeded'
    $bb = @($plans | Where-Object name -eq 'BB Basic')[0]
    $dial = @($plans | Where-Object name -eq 'Dial-up 10h')[0]
    $null = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$plan.id;hasNexusLandline=$false} 400
    $request = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false} 201
    Check ($request.planName -eq 'BB Basic' -and $request.customerName -eq $customer.name) 'request contains correct customer and active plan'
    $order = Call $retail "/requests/$($request.id)/confirm" 'POST' $null 201
    $retry = Call $retail "/requests/$($request.id)/confirm" 'POST'
    Check ($order.code -ceq 'B0000000004' -and $order.status -eq 'Pending' -and $retry.code -eq $order.code) 'Order ID, Pending and safe confirmation retry'

    $route = "/orders/$($order.code)"
    $null = Call $technical "$route/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true} 410
    $null = Call $retail "$route/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true} 403
    $null = Call $technical "$route/connection" 'POST' $null 403
    $null = Call $techLead "$route/connection" 'POST' $null 409
    $pending = @(Call $technical '/orders?status=Pending')
    Check ($pending[0].code -eq $order.code) 'Technical Pending queue, retired /assessment (410), and restricted /connection guards'
    $connected = Complete-WorkflowOrder $order.code
    $again = Call $techLead "$route/connection" 'POST'
    Check ($connected.status -eq 'Connected' -and $connected.accountId -ceq 'B101000000000004' -and
        $again.accountId -eq $connected.accountId) 'Connected, Account ID and safe idempotent connection check'
    $tracking = Call $retail "$route"
    $found = @(Call $retail "/orders?code=$($order.code)")
    Check (($tracking.history.status -join ',') -eq 'Pending,PendingInitialBilling,SurveyPending,SurveySubmitted,PendingFinalBilling,ReadyForInstallation,InstallationSubmitted,Connected' -and $found[0].accountId -eq $connected.accountId) 'Retail order search and full 8-step audit history'
    $feedbackText = "K$([char]0x1EBF)t n$([char]0x1ED1)i ho$([char]0x1EA1)t $([char]0x0111)$([char]0x1ED9)ng $([char]0x1ED5)n $([char]0x0111)$([char]0x1ECB)nh."
    $null = Call $retail "$route/feedback" 'POST' @{rating=5;comment=$feedbackText} 201
    Check ((Call $retail $route).feedback[0].rating -eq 5) 'feedback saved on the connected order'

    $billingRoute = "/billing/accounts/$($connected.accountId)"
    $null = Call $retail $billingRoute 'GET' $null 403
    $null = Call $billing '/billing/accounts/B101999999999999' 'GET' $null 404
    $lookup = Call $billing $billingRoute
    Check ($lookup.status -eq 'NotBilled' -and $lookup.orderId -eq $order.code) 'Billing resolves the same connected Account ID'
    $billingList = Call $billing '/billing/accounts'
    $billingSearch = @(Call $billing "/billing/accounts?q=$($connected.accountId)")
    $retailBillingSearch = @(Call $retail "/retail/billing/accounts?q=$($customer.phone)")
    Check (@($billingList).Count -ge 1 -and $billingList[0].accountId -eq $connected.accountId -and
        $billingSearch.Count -eq 1 -and $retailBillingSearch.Count -ge 1) 'Billing persistent DB accounts list and ?q= search'

    $null = Call $billing "$billingRoute/payment" 'POST' $null 409
    $bill = Call $billing $billingRoute 'POST'
    $expectedTotal = [Math]::Round($bb.price * 1.1224, 2) # Service only: deposit was collected separately before activation
    Check ($bill.rentalAmount -eq $bb.price -and $bill.depositAmount -eq 0 -and $bill.taxAmount -eq 27.54 -and $bill.totalAmount -eq $expectedTotal -and $bill.status -eq 'Unpaid') 'service invoice: rental snapshot, no duplicate deposit, 12.24% tax, and unpaid status'

    $duplicatePeriod = @{periodStart=$bill.billingPeriodStart;periodEnd=$bill.billingPeriodEnd}
    $null = Call $billing $billingRoute 'POST' $duplicatePeriod 409
    $afterDuplicate = Call $billing $billingRoute
    Check ($afterDuplicate.invoices.Count -eq 1 -and $afterDuplicate.dueAmount -eq $expectedTotal) 'B02 same billing period cannot add charges or roll over its own debt'
    $null = Call $billing "$billingRoute/payment" 'POST' @{amount=1;operationId=$null} 400

    $null = Call $billing "$billingRoute/payment" 'POST' @{amount=-5} 400
    Check $true 'negative payment amount rejected with 400'

    # Retail till-date billing view
    $retailLookup = Call $retail "/retail/billing/accounts/$($connected.accountId)"
    Check ($retailLookup.status -eq 'Unpaid' -and $retailLookup.totalAmount -eq $expectedTotal) 'Retail till-date billing view'

    # Partial payments rejected across Retail and Billing; Retail settles invoice in full
    $null = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' @{amount=100;note='Partial retail rejected';operationId=[Guid]::NewGuid().ToString();invoiceId=$bill.invoiceId} 400
    $null = Call $billing "$billingRoute/payment" 'POST' @{amount=100;note='Partial billing rejected';operationId=[Guid]::NewGuid().ToString();invoiceId=$bill.invoiceId} 400
    Check $true 'Retail and Billing reject partial invoice payments with 400'

    $settlementInput = @{amount=$expectedTotal;note='Cash full payment at outlet';operationId=[Guid]::NewGuid().ToString();invoiceId=$bill.invoiceId}
    $paid = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' $settlementInput
    $paidAgain = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' $settlementInput
    Check ($paid.status -eq 'Paid' -and $paid.paidAmount -eq $expectedTotal -and $paid.dueAmount -eq 0 -and $paidAgain.payments.Count -eq 1 -and $paidAgain.payments[0].id -eq $paid.payments[0].id) 'B03 retail full payment retry preserves one payment'
    $null = Call $billing "$billingRoute/payment" 'POST' $settlementInput 409
    $changedSettlement = $settlementInput.Clone(); $changedSettlement.amount = 253.00
    $null = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' $changedSettlement 409
    $billAgain = Call $billing $billingRoute 'POST'
    $stored = Call $billing $billingRoute
    Check ($paid.status -eq 'Paid' -and $paid.paidAt -and $paidAgain.paidAt -eq $paid.paidAt -and
        $billAgain.paidAt -eq $paid.paidAt -and $stored.paidAt -eq $paid.paidAt -and $stored.dueAmount -eq 0) 'payment persists and create/payment retries preserve the original record'

    $dialRequest = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$dial.id;hasNexusLandline=$false} 201
    $dialOrder = Call $retail "/requests/$($dialRequest.id)/confirm" 'POST' $null 201
    $dialRoute = "/orders/$($dialOrder.code)"
    $null = Call $retail "$dialRoute/initial-payment" 'POST' @{amount=325;operationId="smoke-dial-s1-$([Guid]::NewGuid().ToString('N').Substring(0,12))";method='Cash';reference="SMOKE-DIAL-$($dialOrder.code)";note='Dial-up Stage 1'}
    $null = Call $billing "$dialRoute/initial-payment/confirm" 'POST' @{note='Confirmed Dial-up deposit'}
    $null = Call $technical "$dialRoute/survey-report" 'POST' @{distanceMeters=90;distanceOk=$true;serverAvailable=$true;proposedEquipmentFee=0;proposedInstallationFee=0;siteNotes='Missing landline flag'} 400
    $null = Call $technical "$dialRoute/survey-report" 'POST' @{distanceMeters=90;distanceOk=$true;serverAvailable=$true;landlineFeasible=$false;proposedEquipmentFee=0;proposedInstallationFee=0;siteNotes='No copper pair'} 201
    $null = Call $techLead "$dialRoute/survey-report/review" 'POST' @{decision='NotFeasible';approvedEquipmentFee=0;approvedInstallationFee=0} 400
    $rejected = Call $techLead "$dialRoute/survey-report/review" 'POST' @{decision='NotFeasible';approvedEquipmentFee=0;approvedInstallationFee=0;reviewNote='No line available.'}
    $null = Call $techLead "$dialRoute/connection" 'POST' $null 409
    $null = Call $retail "$dialRoute/feedback" 'POST' @{rating=5;comment='Too early'} 409
    Check ($rejected.order.status -eq 'NotFeasible' -and $dialOrder.code -ceq 'D0000000005') 'Dial-up landline check, TechLead NotFeasible and second serial'

    # ========================================================
    # Group 2: Retail Shops, Vendors & Equipment Inventory
    # ========================================================

    # 1. Retail Shops
    $initialShops = Call $admin '/admin/retail-shops'
    Check (@($initialShops).Count -ge 3) 'seeded retail shops present'
    $shopPayload = @{code='RS-TEST-01';name='Smoke Test Outlet';cityCode='101';address='999 Test Blvd';phone='02812345678';active=$true}
    $createdShop = Call $admin '/admin/retail-shops' 'POST' $shopPayload 201
    Check ($createdShop.code -eq 'RS-TEST-01' -and $createdShop.name -eq 'Smoke Test Outlet') 'retail shop creation'
    $null = Call $admin '/admin/retail-shops' 'POST' @{code='rs-test-01';name='Dup Outlet';cityCode='101';address='1 Dup Way';phone='02812345679';active=$true} 409
    Check $true 'retail shop lowercase duplicate code rejected with 409'
    $lookupBefore = @(Call $retail '/retail-shops?cityCode=101')
    Check (@($lookupBefore | Where-Object code -eq 'RS-TEST-01').Count -eq 1) 'retail shop public/staff city lookup'
    $updatedShop = Call $admin "/admin/retail-shops/$($createdShop.id)" 'PUT' @{code='RS-TEST-01';name='Smoke Test Outlet Updated';cityCode='101';address='999 Test Blvd Suite 2';phone='02812345678';active=$true}
    Check ($updatedShop.name -eq 'Smoke Test Outlet Updated') 'retail shop update'
    $null = Call $admin "/admin/retail-shops/$($createdShop.id)" 'DELETE' $null 204
    $lookupAfter = @(Call $retail '/retail-shops?cityCode=101')
    Check (@($lookupAfter | Where-Object code -eq 'RS-TEST-01').Count -eq 0) 'retail shop soft delete excludes from active lookup'

    # 2. Vendors
    $initialVendors = Call $admin '/admin/vendors'
    Check (@($initialVendors).Count -ge 3) 'seeded vendors present'
    $vendorPayload = @{code='VND-SMOKE';name='Smoke Systems Ltd';contactPerson='David Test';phone='0987654321';email='david@smokesystems.vn';address='456 Vendor Way';active=$true}
    $createdVendor = Call $admin '/admin/vendors' 'POST' $vendorPayload 201
    Check ($createdVendor.code -eq 'VND-SMOKE' -and $createdVendor.contactPerson -eq 'David Test') 'vendor creation'
    $updatedVendor = Call $admin "/admin/vendors/$($createdVendor.id)" 'PUT' @{code='VND-SMOKE';name='Smoke Systems Ltd Global';contactPerson='David Test';phone='0987654321';email='david@smokesystems.vn';address='456 Vendor Way';active=$true}
    Check ($updatedVendor.name -eq 'Smoke Systems Ltd Global') 'vendor update'
    $null = Call $admin "/admin/vendors/$($createdVendor.id)" 'DELETE' $null 204
    Check ((Call $admin '/admin/vendors' | Where-Object id -eq $createdVendor.id).active -eq $false) 'vendor soft delete'

    # 3. Product Equipment Stock & Purchases Flow
    $invProduct = Call $admin '/products' 'POST' @{name='Fiber Optical ONT Unit';description='Dual band smoke test ONT';active=$true;quantityInStock=10;replacementPrice=85.00} 201
    Check ($invProduct.quantityInStock -eq 10 -and $invProduct.replacementPrice -eq 85.00) 'product created with initial stock and replacement price'

    # Place purchase order
    $poPayload = @{vendorId=$initialVendors[0].id;productId=$invProduct.id;quantity=20;unitPrice=60.00;note='Smoke replenishment order'}
    $po = Call $admin '/admin/purchases' 'POST' $poPayload 201
    Check ($po.status -eq 'Ordered' -and $po.orderNumber -like 'PO-*' -and $po.totalAmount -eq 1200.00 -and $po.paidAmount -eq 0) 'purchase order placed'

    # Receive purchase order -> increases stock automatically
    $receivedPo = Call $admin "/admin/purchases/$($po.id)/receive" 'POST' $null 200
    Check ($receivedPo.status -eq 'Received' -and $receivedPo.receivedAt) 'purchase order marked received'
    $reloadedProduct = (Call $admin '/products' | Where-Object id -eq $invProduct.id)
    Check ($reloadedProduct.quantityInStock -eq 30) 'product stock automatically incremented on PO receive (10 + 20 = 30)'

    # Cancel purchase order flow
    $po2 = Call $admin '/admin/purchases' 'POST' @{vendorId=$initialVendors[0].id;productId=$invProduct.id;quantity=5;unitPrice=60.00} 201
    $cancelledPo = Call $admin "/admin/purchases/$($po2.id)/cancel" 'POST' $null 200
    Check ($cancelledPo.status -eq 'Cancelled') 'purchase order cancellation'
    $null = Call $admin "/admin/purchases/$($po2.id)/receive" 'POST' $null 409
    $null = Call $admin '/admin/vendor-payments' 'POST' @{purchaseOrderId=$po2.id;amount=10.00;method='Cash'} 409
    Check $true 'cancelled purchase order cannot be received or paid'

    # 4. Vendor Payments (Full-Balance Only)
    $null = Call $admin '/admin/vendor-payments' 'POST' @{purchaseOrderId=$po.id;amount=700.00;method='BankTransfer';reference='VCB-PARTIAL';note='Partial rejected'} 400
    $null = Call $admin '/admin/vendor-payments' 'POST' @{purchaseOrderId=$po.id;amount=1300.00;method='Cash';note='Overpayment rejected'} 400
    $paymentPayload = @{purchaseOrderId=$po.id;amount=1200.00;method='BankTransfer';reference='VCB-SMOKE-01';note='Full payment for PO'}
    $payment = Call $admin '/admin/vendor-payments' 'POST' $paymentPayload 201
    Check ($payment.paymentNumber -like 'VP-*' -and $payment.amount -eq 1200.00 -and $payment.method -eq 'BankTransfer') 'vendor full payment recorded (partial & overpayment rejected with 400)'
    $poAfterPay = (Call $admin '/admin/purchases' | Where-Object id -eq $po.id)
    Check ($poAfterPay.paidAmount -eq 1200.00 -and $poAfterPay.paymentStatus -eq 'Paid') 'purchase order paidAmount and Paid status updated'
    $null = Call $admin '/admin/vendor-payments' 'POST' @{purchaseOrderId=$po.id;amount=100.00;method='Cash'} 409
    Check $true 'duplicate payment on already-paid purchase order rejected with 409'

    # 5. Technical Equipment Allocation & Stock Decrement
    $equipStock = Call $technical '/technical/equipment'
    Check (@($equipStock).Count -ge 4) 'technical equipment stock overview'
    $stockItem = $equipStock | Where-Object id -eq $invProduct.id
    Check ($stockItem.quantityInStock -eq 30 -and $stockItem.pendingAllocations -eq 0) 'technical equipment reflects current stock and per-SKU pendingAllocations = 0'
    $equipSummary = Call $technical '/technical/equipment/summary'
    Check ($equipSummary.pendingFeasibleOrders -ge 0) 'technical equipment summary returns global pending feasible orders'
    $null = Call $retail '/technical/equipment/summary' 'GET' $null 403

    # Create new order and activate via 8-step workflow with equipment allocation
    $equipRequest = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false} 201
    $equipOrder = Call $retail "/requests/$($equipRequest.id)/confirm" 'POST' $null 201
    $equipConnected = Complete-WorkflowOrder $equipOrder.code $invProduct.id
    Check ($equipConnected.status -eq 'Connected' -and $equipConnected.assignedProductId -eq $invProduct.id) 'connection activated with equipment allocation'
    $productAfterAllocation = (Call $admin '/products' | Where-Object id -eq $invProduct.id)
    Check ($productAfterAllocation.quantityInStock -eq 29) 'product stock automatically decremented on connection allocation (30 - 1 = 29)'

    # Verify ConnectionCount > 1 stock check and multi-unit decrement
    $bulkEquipProd = Call $admin '/products' 'POST' @{name='Smoke Bulk ONT';description='Multi-unit stock test';active=$true;quantityInStock=1;replacementPrice=50} 201
    $bulkReq = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=2} 201
    $bulkOrder = Call $retail "/requests/$($bulkReq.id)/confirm" 'POST' $null 201
    $null = Advance-ToSurveyApproved $bulkOrder.code
    $null = Call $billing "/orders/$($bulkOrder.code)/final-payment/confirm" 'POST' @{note='Confirm $0 Stage 2'}
    $null = Call $technical "/orders/$($bulkOrder.code)/installation-report" 'POST' @{assignedProductId=$bulkEquipProd.id;signalTestPassed=$true;customerRepresentative='Bulk Rep';customerAccepted=$true} 400
    $null = Call $admin "/products/$($bulkEquipProd.id)" 'PUT' @{name='Smoke Bulk ONT';description='Multi-unit stock test';active=$true;quantityInStock=5;replacementPrice=50}
    $null = Call $technical "/orders/$($bulkOrder.code)/installation-report" 'POST' @{assignedProductId=$bulkEquipProd.id;signalTestPassed=$true;customerRepresentative='Bulk Rep';customerAccepted=$true} 201
    $bulkConn = (Call $techLead "/orders/$($bulkOrder.code)/installation-report/review" 'POST' @{decision='Approved';reviewNote='Bulk ONT approved'}).order
    Check ($bulkConn.status -eq 'Connected' -and ((Call $technical '/products' | Where-Object id -eq $bulkEquipProd.id).quantityInStock -eq 3)) '8-step activation enforces and decrements stock by ConnectionCount (5 - 2 = 3)'

    # 6. Customer Damaged Equipment Incident Recording
    $incidentPayload = @{
        accountId = $equipConnected.accountId
        productId = $invProduct.id
        description = 'Customer router damaged by electrical power surge during storm'
        replacementFee = 85.00
    }
    $incident = Call $technical '/technical/incidents' 'POST' $incidentPayload 201
    Check ($incident.accountId -eq $equipConnected.accountId -and $incident.productId -eq $invProduct.id -and $incident.replacementFee -eq 85.00 -and $incident.settled -eq $false) 'damaged equipment incident recorded'
    $incidentsList = Call $technical '/technical/incidents'
    Check (@($incidentsList | Where-Object id -eq $incident.id).Count -eq 1) 'technical incidents list includes recorded incident'

    # Auto-include unsettled equipment incident fee into next invoice and mark incident settled
    $incidentBill = Call $billing "/billing/accounts/$($equipConnected.accountId)" 'POST' @{localMinutes=0;stdMinutes=0;mobileMinutes=0}
    Check ($incidentBill.equipmentFee -eq 85.00) 'unsettled equipment incident replacement fee auto-included in invoice'
    $settledIncident = @(Call $technical '/technical/incidents?settled=true' | Where-Object id -eq $incident.id)
    Check ($settledIncident.Count -eq 1 -and $settledIncident[0].settled -eq $true) 'equipment incident marked settled upon invoice creation'
    # Verify RolledOver behavior on subsequent billing cycle before paying
    $equipmentBill = Call $billing "/billing/accounts/$($equipConnected.accountId)"
    $nextEquipmentStart = [DateTime]::Parse($equipmentBill.billingPeriodEnd).ToUniversalTime()
    $rolledNextBill = Call $billing "/billing/accounts/$($equipConnected.accountId)" 'POST' @{localMinutes=0;stdMinutes=0;mobileMinutes=0;periodStart=$nextEquipmentStart.ToString('o');periodEnd=$nextEquipmentStart.AddMonths(1).ToString('o')}
    Check (@($rolledNextBill.invoices | Where-Object status -eq 'RolledOver').Count -eq 1) 'prior unpaid invoice rolled over cleanly without double-counting'
    $null = Call $billing "/billing/accounts/$($equipConnected.accountId)/payment" 'POST'

    # ==================== Group 3: Connection Lifecycle & 5-Criteria Advanced Search ====================

    # 7. Connection Lifecycle (Suspend, Reactivate, Terminate & Deposit Refund)
    $allConnections = @(Call $technical '/connections')
    Check ($allConnections.Count -ge 2) 'connections list endpoint returns active connections'
    $connDetail = Call $retail "/connections/$($equipConnected.accountId)"
    Check ($connDetail.accountId -eq $equipConnected.accountId -and $connDetail.status -eq 'Active') 'connection detail retrieval'

    # Direct lifecycle mutations are TechLead-only (Technical gets 403 and must submit a request)
    $null = Call $technical "/technical/connections/$($equipConnected.accountId)/suspend" 'POST' @{reason='Unauthorized direct suspend'} 403
    $suspendedConn = Call $techLead "/technical/connections/$($equipConnected.accountId)/suspend" 'POST' @{reason='Scheduled fiber line maintenance'}
    Check ($suspendedConn.status -eq 'TemporarilyInactive' -and $suspendedConn.suspendReason -eq 'Scheduled fiber line maintenance' -and $suspendedConn.suspendedAt) 'TechLead direct suspend transitions connection to TemporarilyInactive (Technical 403)'

    $null = Call $technical "/technical/connections/$($equipConnected.accountId)/reactivate" 'POST' $null 403
    $reactivatedConn = Call $techLead "/technical/connections/$($equipConnected.accountId)/reactivate" 'POST'
    Check ($reactivatedConn.status -eq 'Active' -and !$reactivatedConn.suspendReason) 'TechLead direct reactivate restores connection to Active (Technical 403)'

    # 7b. Connection Lifecycle Change Request Workflow (Retail & Technical submit -> TechLead & Admin approve/reject)
    $null = Call $retail '/lifecycle-requests' 'POST' @{connectionId=$connDetail.id;action='Suspend';reason=''} 400
    $retailSuspendReq = Call $retail '/lifecycle-requests' 'POST' @{connectionId=$connDetail.id;action='Suspend';reason='Customer counter request for travel hold'} 201
    Check ($retailSuspendReq.status -eq 'Pending' -and $retailSuspendReq.action -eq 'Suspend' -and $retailSuspendReq.requestedById -gt 0) 'retail submits Suspend lifecycle request'
    $null = Call $technical '/lifecycle-requests' 'POST' @{connectionId=$connDetail.id;action='Terminate';reason='Duplicate pending conflict'} 409
    $null = Call $technical "/lifecycle-requests/$($retailSuspendReq.id)/approve" 'POST' $null 403
    $null = Call $retail "/lifecycle-requests/$($retailSuspendReq.id)/approve" 'POST' $null 403
    $approvedSuspendReq = Call $techLead "/lifecycle-requests/$($retailSuspendReq.id)/approve" 'POST' @{note='Approved travel hold'}
    Check ($approvedSuspendReq.status -eq 'Approved' -and $approvedSuspendReq.currentConnectionStatus -eq 'TemporarilyInactive') 'techLead approves retail Suspend request and updates connection'

    $techReactivateReq = Call $technical '/lifecycle-requests' 'POST' @{connectionId=$connDetail.id;action='Reactivate';reason='Line check complete'} 201
    Check ($techReactivateReq.status -eq 'Pending' -and $techReactivateReq.action -eq 'Reactivate') 'technical submits Reactivate lifecycle request'
    $null = Call $technical "/lifecycle-requests/$($techReactivateReq.id)/reject" 'POST' @{note='Forbidden self-reject'} 403
    $approvedReactivateReq = Call $admin "/lifecycle-requests/$($techReactivateReq.id)/approve" 'POST' @{note='Restored by Admin'}
    Check ($approvedReactivateReq.status -eq 'Approved' -and $approvedReactivateReq.currentConnectionStatus -eq 'Active') 'admin approves technical Reactivate request and restores connection'

    $retailTermRejectReq = Call $retail '/lifecycle-requests' 'POST' @{connectionId=$connDetail.id;action='Terminate';reason='Accidental cancellation request'} 201
    $rejectedTermReq = Call $techLead "/lifecycle-requests/$($retailTermRejectReq.id)/reject" 'POST' @{note='Customer decided to keep service'}
    Check ($rejectedTermReq.status -eq 'Rejected' -and $rejectedTermReq.currentConnectionStatus -eq 'Active') 'techLead rejects Terminate request without closing connection'

    # 8. 5-Criteria Advanced Search (Orders & Connections)
    $escapedCustomerTerm = [uri]::EscapeDataString($searchTerm)
    $searchOrders = @(Call $retail "/orders/search?code=$($equipOrder.code)&customerName=$escapedCustomerTerm&serviceType=B&phone=0900000001&status=Connected")
    Check ($searchOrders.Count -eq 1 -and $searchOrders[0].code -eq $equipOrder.code) '5-criteria advanced order search'
    $searchConns = @(Call $technical "/connections?code=$($equipConnected.accountId)&customerName=$escapedCustomerTerm&serviceType=B&phone=0900000001&status=Active")
    Check ($searchConns.Count -eq 1 -and $searchConns[0].accountId -eq $equipConnected.accountId) '5-criteria advanced connection search'

    # ==================== Group 4: Customer Documents, Plan Changes & Dynamic FAQ ====================

    # 9. Customer Document Archival (Indexed by Year & CityCode)
    $null = Call $retail '/documents' 'POST' @{customerId=$customer.id;documentType='AddressProof';title='Traversal';filePathOrUrl='../../etc/passwd';year=2026;cityCode='101'} 400
    $null = Call $retail '/documents' 'POST' @{customerId=$customer.id;documentType='AddressProof';title='Bad Ext';filePathOrUrl='uploads/documents/2026/101/bad.exe';year=2026;cityCode='101'} 400
    $docPayload = @{
        customerId = $customer.id
        documentType = 'AddressProof'
        title = 'Utility Bill Proof 2026'
        filePathOrUrl = 'uploads/documents/2026/101/smoke-address-proof.pdf'
        year = 2026
        cityCode = '101'
    }
    $createdDoc = Call $retail '/documents' 'POST' $docPayload 201
    Check ($createdDoc.customerId -eq $customer.id -and $createdDoc.year -eq 2026 -and $createdDoc.cityCode -eq '101') 'customer document archival record created'
    $filteredDocs = @(Call $admin "/documents?year=2026&cityCode=101&customerId=$($customer.id)&documentType=AddressProof")
    Check (@($filteredDocs | Where-Object id -eq $createdDoc.id).Count -eq 1) 'customer document filtered by Year, CityCode, CustomerId, and DocumentType'

    # 10. Plan Change Request Workflow (Submit & Approve)
    $newBbPlan = Call $admin '/plans' 'POST' @{name='BB Ultra 128K';type='B';description="128 Kbps $([char]0x00B7) monthly";price=350;active=$true} 201
    $null = Call $retail '/plan-changes' 'POST' @{connectionId=$connDetail.id;targetPlanId=$dial.id;note='Cross-type check'} 400
    $planChangeReq = Call $retail '/plan-changes' 'POST' @{connectionId=$connDetail.id;targetPlanId=$newBbPlan.id;note='Customer requested speed upgrade'} 201
    Check ($planChangeReq.status -eq 'Pending' -and $planChangeReq.targetPlanId -eq $newBbPlan.id -and $planChangeReq.requestedById -gt 0) 'plan change request submitted with requestedById'
    $null = Call $retail '/plan-changes' 'POST' @{connectionId=$connDetail.id;targetPlanId=$newBbPlan.id;note='Duplicate pending check'} 409
    $null = Call $technical "/plan-changes/$($planChangeReq.id)/approve" 'POST' $null 403
    $null = Call $technical "/plan-changes/$($planChangeReq.id)/reject" 'POST' @{note='Forbidden check'} 403
    $approvedPlanChange = Call $techLead "/plan-changes/$($planChangeReq.id)/approve" 'POST'
    Check ($approvedPlanChange.status -eq 'Approved' -and $approvedPlanChange.reviewedAt) 'plan change request approval restricted to TechLead/Admin (Technical 403)'
    $techPlanChangeReq = Call $technical '/plan-changes' 'POST' @{connectionId=$connDetail.id;targetPlanId=$bb.id;note='Technical requested plan migration for review'} 201
    Check ($techPlanChangeReq.status -eq 'Pending' -and $techPlanChangeReq.targetPlanId -eq $bb.id) 'technical can submit plan change request for TechLead/Admin review'
    $null = Call $technical "/plan-changes/$($techPlanChangeReq.id)/approve" 'POST' $null 403
    $null = Call $technical "/plan-changes/$($techPlanChangeReq.id)/reject" 'POST' @{note='Self-reject forbidden'} 403
    $rejectedTechPlanChange = Call $techLead "/plan-changes/$($techPlanChangeReq.id)/reject" 'POST' @{note='Keep upgraded plan active'}
    Check ($rejectedTechPlanChange.status -eq 'Rejected' -and $rejectedTechPlanChange.reviewedAt) 'techLead can reject technical-submitted plan change request'

    # Terminate connection via lifecycle request approval and verify security deposit refund calculation & disbursement
    $null = Call $technical "/technical/connections/$($equipConnected.accountId)/terminate" 'POST' @{note='Direct terminate forbidden for Technical'} 403
    $techTermReq = Call $technical '/lifecycle-requests' 'POST' @{connectionId=$connDetail.id;action='Terminate';reason='Subscriber relocated outside coverage'} 201
    $approvedTermReq = Call $techLead "/lifecycle-requests/$($techTermReq.id)/approve" 'POST' @{note='Confirmed relocation closure'}
    Check ($approvedTermReq.status -eq 'Approved' -and $approvedTermReq.currentConnectionStatus -eq 'PermanentlyInactive') 'techLead approves Terminate request and closes connection'
    $terminatedConn = Call $retail "/connections/$($equipConnected.accountId)"
    Check ($terminatedConn.status -eq 'PermanentlyInactive' -and $terminatedConn.refundStatus -eq 'Pending' -and $terminatedConn.refundAmount -eq 500.00) 'connection permanently terminated with security deposit refund calculated'
    $refundedView = Call $billing "/deposits/$($equipOrder.code)/refunds" 'POST' @{amount=500;operationId=[Guid]::NewGuid().ToString();method='Cheque';reference='CHEQUE-1001';note='Withdrawal refund'}
    Check ($refundedView.status -eq 'Refunded' -and $refundedView.refundedAmount -eq 500.00 -and $refundedView.balance -eq 0) 'security deposit refund disbursed'
    $null = Call $billing "/deposits/$($equipOrder.code)/refunds" 'POST' @{amount=1;operationId=[Guid]::NewGuid().ToString();method='Cheque';reference='CHEQUE-1002';note='Duplicate refund over balance'} 409
    $null = Call $billing "/billing/accounts/$($equipConnected.accountId)/refund" 'POST' @{note='Legacy refund route removed'} 404

    # 11. Customer Queries & Dynamic FAQ Catalog
    $queryPayload = @{
        customerId = $customer.id
        subject = 'Broadband Security Deposit Refund Policy'
        category = 'Billing'
        question = 'When is the $500 Broadband security deposit refunded?'
    }
    $createdQuery = Call $retail '/queries' 'POST' $queryPayload 201
    Check ($createdQuery.status -eq 'Open' -and $createdQuery.category -eq 'Billing') 'customer query logged'
    $answeredQuery = Call $admin "/queries/$($createdQuery.id)/answer" 'POST' @{answer='The refundable security deposit is automatically calculated and refunded upon permanent termination of the connection.';isFaq=$true}
    Check ($answeredQuery.status -eq 'Answered' -and $answeredQuery.isFaq -eq $true) 'customer query answered and promoted to FAQ'
    $faqList = @(Call $public '/faq?category=Billing')
    Check (@($faqList | Where-Object id -eq $createdQuery.id).Count -eq 1) 'public/staff dynamic FAQ catalog returns promoted FAQ entry'
    $closedQuery = Call $retail "/queries/$($createdQuery.id)/close" 'POST'
    Check ($closedQuery.status -eq 'Closed' -and $closedQuery.createdById -gt 0 -and $closedQuery.closedById -gt 0 -and $closedQuery.closedAt) 'customer query closed with actor and timestamp'

    # ==================== Customer Portal, Self-Registration & Suspension Blocking ====================

    # 12. Public cities & unlinked Customer role guard on staff endpoints
    $publicCities = @(Call $guest '/public/cities')
    Check ($publicCities.Count -ge 1 -and (@($publicCities | Where-Object code -eq '101').Count -eq 1)) 'public cities endpoint returns city catalog anonymously'
    $null = Call $admin '/employees' 'POST' @{username='unlinked.cust';displayName='Unlinked Customer';role='Customer';password='Nexus-New-2026!'} 400
    $null = Call $admin '/employees' 'POST' @{username='cus-99';displayName='Reserved Code';role='Retail';password='Nexus-New-2026!'} 400
    Check $true 'admin cannot create unlinked Customer employee or reserved cus-* username'

    # 13. Seeded customer.demo login, /api/session customer claims & strict role isolation
    $demoCust = SignIn 'Customer' 'customer.demo'
    $demoSession = Call $demoCust '/session'
    Check ($demoSession.role -eq 'Customer' -and $demoSession.customerId -eq 1 -and $demoSession.customerCode -eq 'CUS-000001') 'customer.demo session exposes customerId and customerCode'
    foreach ($staffRoute in @(
        '/retail-shops', '/employees', '/customers', '/requests', '/orders',
        '/connections', '/documents', '/plan-changes', '/lifecycle-requests', '/queries',
        '/billing/accounts', "/billing/accounts/$($connected.accountId)",
        '/retail/billing/accounts', '/technical/equipment'
    )) {
        $null = Call $demoCust $staffRoute 'GET' $null 403
    }
    $null = Call $demoCust '/cities'
    $null = Call $demoCust '/plans'
    $null = Call $demoCust '/faq'
    foreach ($staffClient in @($admin, $retail, $technical, $billing)) {
        $null = Call $staffClient '/customer/profile' 'GET' $null 403
    }
    Check $true 'role isolation enforced between Customer and Staff routes'

    # 14. Public /register removed (404), counter auto-provisioned Customer Portal login & dedicated /portal-login
    $null = Call $guest '/register' 'POST' @{name='Blocked';phone='0900000099';address='99 Ave';cityCode='101';username='blocked.reg';password='Nexus-Cust-2026!'} 404
    Check $true 'POST /api/register removed and returns 404'

    $regPayload = @{
        name = 'Smoke Customer Reg'
        phone = '0900000099'
        address = '99 Customer Ave'
        cityCode = '101'
        email = 'cust.reg@example.com'
        contactPerson = 'Smoke Contact'
        customerType = 'Individual'
        createPortalLogin = $true
    }
    $regResult = Call $retail '/customers' 'POST' $regPayload 201
    Check ($regResult.id -gt 0 -and $regResult.code -match '^CUS-\d{6}$' -and $regResult.portalUsername -eq 'smoke.customer.reg' -and $regResult.temporaryPassword.Length -eq 14) 'POST /api/customers with createPortalLogin=true returns one-time credentials'

    $listedCust = @((Call $retail "/customers?q=$($regResult.code)") | Where-Object id -eq $regResult.id)[0]
    Check ($listedCust.portalUsername -eq $regResult.portalUsername -and !$listedCust.temporaryPassword) 'GET /api/customers exposes portalUsername and never leaks temporaryPassword'

    $null = Call $retail "/customers/$($regResult.id)/portal-login" 'POST' $null 409
    $plainCust = Call $retail '/customers' 'POST' @{name='Plain Counter Customer';phone='0900000096';address='96 Plain Ave';cityCode='101';customerType='Individual'} 201
    Check (!$plainCust.portalUsername -and !$plainCust.temporaryPassword) 'POST /api/customers without createPortalLogin creates profile only'
    $provLogin = Call $retail "/customers/$($plainCust.id)/portal-login" 'POST' $null 201
    Check ($provLogin.customerId -eq $plainCust.id -and $provLogin.customerCode -eq $plainCust.code -and $provLogin.username -eq 'plain.counter.customer' -and $provLogin.temporaryPassword.Length -eq 14) 'POST /api/customers/{id}/portal-login provisions one-time credentials (201)'
    $null = Call $retail "/customers/$($plainCust.id)/portal-login" 'POST' $null 409
    $null = Call $retail '/customers' 'POST' @{name='Susp Blocked Login';phone='0900000095';address='95 Susp Ave';cityCode='101';status='SUSPENDED';createPortalLogin=$true} 409
    $suspExisting = Call $retail '/customers' 'POST' @{name='Susp Existing NoLogin';phone='0900000094';address='94 Susp Ave';cityCode='101';status='SUSPENDED'} 201
    $null = Call $retail "/customers/$($suspExisting.id)/portal-login" 'POST' $null 409
    $null = Call $retail '/customers/999999/portal-login' 'POST' $null 404
    foreach ($forbiddenClient in @($technical, $billing, $demoCust)) {
        $null = Call $forbiddenClient "/customers/$($plainCust.id)/portal-login" 'POST' $null 403
        $null = Call $forbiddenClient "/customers/$($plainCust.id)/portal-login/reset-password" 'POST' $null 403
    }
    $adminCustomerNotifs = Call $admin '/notifications?limit=25'
    Check (@($adminCustomerNotifs.items | Where-Object {
        $_.title -eq 'New Customer Profile' -and
        $_.route -eq '/admin/customers' -and
        $_.body -like "*$($regResult.code)*"
    }).Count -ge 1) 'admin receives New Customer Profile notification on customer creation'
    Check $true 'duplicate/suspended/missing/unauthorized /portal-login and reset-password guards return 409/404/403'

    $regClient = SignIn 'Customer' $regResult.portalUsername $regResult.temporaryPassword
    $regSession = Call $regClient '/session'
    Check ($regSession.role -eq 'Customer' -and $regSession.username -eq $regResult.portalUsername -and $regSession.customerId -eq $regResult.id -and $regSession.customerCode -eq $regResult.code) 'provisioned customer signs in immediately with auto-generated credentials'

    # 15. Customer Portal self-service workflows + IDOR protection
    $custProfile = Call $regClient '/customer/profile'
    Check ($custProfile.username -eq $regResult.portalUsername -and $custProfile.status -eq 'ACTIVE') 'customer profile read'
    $updatedProfile = Call $regClient '/customer/profile' 'PUT' @{
        name = 'Smoke Customer Updated'
        phone = '0900000098'
        address = '100 Customer Ave'
        cityCode = '101'
        email = 'cust.updated@example.com'
        contactPerson = 'Updated Contact'
        customerType = 'Corporate'
        status = 'SUSPENDED'
    }
    Check ($updatedProfile.name -eq 'Smoke Customer Updated' -and $updatedProfile.status -eq 'ACTIVE' -and $updatedProfile.customerType -eq 'Individual') 'customer profile update preserves ACTIVE status and read-only Individual customerType'
    $null = Call $regClient '/customer/profile' 'PUT' @{
        name = 'Smoke Customer Dup Phone'
        phone = $plainCust.phone
        address = '100 Customer Ave'
        cityCode = '101'
    } 409
    Check $true 'customer profile update rejects duplicate Individual phone with 409'

    # Customer self-service online ordering is removed -> /customer/requests returns 404
    $null = Call $regClient '/customer/requests' 'GET' $null 404
    $null = Call $regClient '/customer/requests' 'POST' @{planId=$bb.id;hasNexusLandline=$false;connectionCount=1} 404
    Check $true 'customer online ordering endpoints /customer/requests are removed (404)'

    $custReq = Call $retail '/requests' 'POST' @{customerId=$regResult.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1} 201
    $custOrder = Call $retail "/requests/$($custReq.id)/confirm" 'POST' $null 201

    # DELETE /requests/{id} cleanup + atomic POST /orders + product archive/deactivate-while-committed guard
    $delReq = Call $retail '/requests' 'POST' @{customerId=$regResult.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1} 201
    $null = Call $retail "/requests/$($delReq.id)" 'DELETE' $null 204
    $null = Call $retail "/requests/$($delReq.id)" 'DELETE' $null 404
    $null = Call $retail "/requests/$($custReq.id)" 'DELETE' $null 409
    Check $true 'DELETE /requests/{id} deletes pending request (204) and rejects missing (404) or confirmed (409)'

    $atomicProd = Call $admin '/products' 'POST' @{name='Atomic WalkIn ONT';description='POST /orders & archive guard';active=$true;quantityInStock=1;replacementPrice=55} 201
    $atomicOrder = Call $retail '/orders' 'POST' @{customerId=$regResult.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1;requestedProductId=$atomicProd.id} 201
    Check ($atomicOrder.status -eq 'Pending' -and $atomicOrder.code -match '^B\d{10}$' -and $atomicOrder.request.requestedProductId -eq $atomicProd.id) 'POST /orders atomically creates and confirms walk-in order with locked router'
    $null = Call $admin "/products/$($atomicProd.id)" 'DELETE' $null 409
    $null = Call $admin "/products/$($atomicProd.id)" 'PUT' @{name='Atomic WalkIn ONT';description='POST /orders & archive guard';active=$false;quantityInStock=1;replacementPrice=55} 409
    $null = Call $retail "/orders/$($atomicOrder.code)/cancel" 'POST' @{reason='Release committed router for archive test'} 200
    $null = Call $admin "/products/$($atomicProd.id)" 'DELETE' $null 204
    Check $true 'product archive/deactivate blocked (409) while committed and succeeds (204) after cancellation'
    $null = Call $regClient "/customer/orders/$($custOrder.code)/feedback" 'POST' @{rating=5;comment='Too early'} 409
    $custConnOrder = Complete-WorkflowOrder $custOrder.code
    $custAccountId = $custConnOrder.accountId

    $custOrders = @(Call $regClient '/customer/orders')
    Check (@($custOrders | Where-Object code -eq $custOrder.code).Count -eq 1) 'customer orders list includes own order'
    $custConns = @(Call $regClient '/customer/connections')
    $custConn = ($custConns | Where-Object accountId -eq $custAccountId)[0]
    Check ($custConn.status -eq 'Active') 'customer connections list includes own active connection'

    # IDOR 404 checks against customer.demo's resources
    $null = Call $regClient '/customer/orders/B0000000001' 'GET' $null 404
    $null = Call $regClient '/customer/orders/B0000000001/feedback' 'POST' @{rating=5;comment='IDOR check'} 404
    $null = Call $regClient '/customer/billing/B101000000000001/payments' 'POST' @{amount=10;note='IDOR check'} 404
    $null = Call $regClient '/customer/plan-changes' 'POST' @{connectionId=1;targetPlanId=$newBbPlan.id;note='IDOR check'} 404
    Check $true 'IDOR cross-customer access returns 404'

    # Billing & PayPal Sandbox full-balance online payment (Channel = CustomerPortal, Method = PayPal)
    $null = Call $billing "/billing/accounts/$custAccountId" 'POST'
    $custBillsBefore = @(Call $regClient '/customer/billing')
    $custBill = ($custBillsBefore | Where-Object accountId -eq $custAccountId)[0]
    Check ($custBill.status -eq 'Unpaid' -and $custBill.dueAmount -gt 0) 'customer billing view shows unpaid invoice'
    $null = Call $regClient "/customer/billing/$custAccountId/payments" 'POST' @{invoiceId=$custBill.invoiceId;amount=100.00;note='Partial rejected';operationId=[Guid]::NewGuid().ToString()} 400
    Check $true 'customer online PayPal checkout rejects partial payment amounts with 400'
    $onlineInput = @{invoiceId=$custBill.invoiceId;note='Online PayPal full settlement';operationId=[Guid]::NewGuid().ToString()}
    $onlineFull = Call $regClient "/customer/billing/$custAccountId/payments" 'POST' $onlineInput 201
    $onlineReplay = Call $regClient "/customer/billing/$custAccountId/payments" 'POST' $onlineInput 201
    $paypalReceipt = @($onlineFull.payments | Where-Object channel -eq 'CustomerPortal')[0]
    Check ($onlineReplay.paidAmount -eq $custBill.dueAmount -and $onlineReplay.payments.Count -eq 1) 'B03 customer PayPal payment retry shares the original receipt'
    Check ($onlineFull.status -eq 'Paid' -and $onlineFull.dueAmount -eq 0 -and $null -ne $paypalReceipt -and $paypalReceipt.method -eq 'PayPal' -and $paypalReceipt.reference -match '^PP-[A-F0-9]{8,}$') 'customer online PayPal full settlement marks invoice Paid with PayPal method and PP- reference'

    # Self-service plan change + Technical approval
    $custPlanChange = Call $regClient '/customer/plan-changes' 'POST' @{connectionId=$custConn.id;targetPlanId=$newBbPlan.id;note='Upgrade via portal'} 201
    $null = Call $regClient '/customer/plan-changes' 'POST' @{connectionId=$custConn.id;targetPlanId=$newBbPlan.id;note='Dup'} 409
    $custPlanChanges = @(Call $regClient '/customer/plan-changes')
    Check (@($custPlanChanges | Where-Object id -eq $custPlanChange.id).Count -eq 1) 'customer plan change created and listed'
    $approvedCustPc = Call $admin "/plan-changes/$($custPlanChange.id)/approve" 'POST'
    Check ($approvedCustPc.status -eq 'Approved') 'staff approved customer-submitted plan change'

    # Self-service query + Retail answer
    $custQuery = Call $regClient '/customer/queries' 'POST' @{subject='Portal Billing Question';category='Billing';question='Can I download my receipt online?'} 201
    $custQueries = @(Call $regClient '/customer/queries')
    Check (@($custQueries | Where-Object id -eq $custQuery.id).Count -eq 1) 'customer query created and listed'
    $null = Call $retail "/queries/$($custQuery.id)/answer" 'POST' @{answer='Yes, payment history is available in your billing tab.';isFaq=$false}
    $answeredCustQuery = (@(Call $regClient '/customer/queries') | Where-Object id -eq $custQuery.id)[0]
    Check ($answeredCustQuery.status -eq 'Answered' -and $answeredCustQuery.answer) 'customer sees staff answer to query'

    # Self-service order feedback
    $custFeedback = Call $regClient "/customer/orders/$($custOrder.code)/feedback" 'POST' @{rating=5;comment='Great self-service experience!'} 201
    $null = Call $regClient "/customer/orders/$($custOrder.code)/feedback" 'POST' @{rating=4;comment='Duplicate feedback attempt'} 409
    $custOrderDetail = Call $regClient "/customer/orders/$($custOrder.code)"
    Check ($custFeedback.rating -eq 5 -and $custOrderDetail.feedback.Count -eq 1 -and $custOrderDetail.feedback[0].comment -eq 'Great self-service experience!') 'customer feedback persisted on order detail and duplicate rejected with 409'

    # Per-device push token registration, validation, reassignment, and unregister
    $pushAnon = @{ Cookies = [Microsoft.PowerShell.Commands.WebRequestSession]::new(); Token = $null }
    $null = Call $pushAnon '/push-tokens' 'POST' @{token='fcm_smoke_unauthenticated_000001';platform='android'} 401
    $null = Call $regClient '/push-tokens' 'POST' @{token='too_short';platform='android'} 400
    $null = Call $regClient '/push-tokens' 'POST' @{token='fcm_smoke_bad_platform_000000001';platform='windows'} 400
    $smokePushTok = 'fcm_smoke_customer_token_0000001'
    $null = Call $regClient '/push-tokens' 'POST' @{token=$smokePushTok;platform='android'} 204
    $null = Call $retail '/push-tokens' 'POST' @{token=$smokePushTok;platform='ios'} 204
    $null = Call $retail '/push-tokens/unregister' 'POST' @{token=$smokePushTok} 204
    $null = Call $retail '/push-tokens/unregister' 'POST' @{token=$smokePushTok} 204
    Check $true 'push token auth/validation, shared-device upsert, and idempotent unregister pass'

    # Bulk policy regression: independently specified boundaries, all services, and recurring bills.
    $bulkCases = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../../docs/fixtures/bulk-discount-cases.json') -Raw | ConvertFrom-Json
    $bulkPlans = @(
        @{ type = 'B'; plan = $bb; rental = [decimal]225; deposit = [decimal]500 },
        @{ type = 'D'; plan = $dial; rental = [decimal]50; deposit = [decimal]325 },
        @{ type = 'T'; plan = $landlineTariffPlan; rental = [decimal]125; deposit = [decimal]250 }
    )
    foreach ($bulkCase in $bulkCases) {
        foreach ($bulkPlan in $bulkPlans) {
            $count = [int]$bulkCase.count
            $bulkRequest = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bulkPlan.plan.id;hasNexusLandline=$true;connectionCount=$count} 201
            $bulkTestOrder = Call $retail "/requests/$($bulkRequest.id)/confirm" 'POST' $null 201
            $bulkTestConnection = Complete-WorkflowOrder $bulkTestOrder.code
            $bulkDeposit = Call $retail "/deposits/$($bulkTestOrder.code)"
            $bulkRoute = "/billing/accounts/$($bulkTestConnection.accountId)"
            $expectedRental = $bulkPlan.rental * $count
            $expectedDeposit = [decimal]$bulkCase.deposit.($bulkPlan.type)
            $expectedDiscount = $bulkPlan.deposit * $count - $expectedDeposit
            $firstBulkBill = Call $billing $bulkRoute 'POST'
            Check ($firstBulkBill.rentalAmount -eq $expectedRental -and $firstBulkBill.subtotal -eq $expectedRental -and
                $bulkDeposit.requiredAmount -eq $expectedDeposit -and ($bulkDeposit.grossAmount - $bulkDeposit.requiredAmount) -eq $expectedDiscount -and
                $bulkDeposit.discountPercent -eq $bulkCase.percent -and $firstBulkBill.depositAmount -eq 0 -and $firstBulkBill.discountAmount -eq 0 -and
                $firstBulkBill.taxAmount -eq [Math]::Round($expectedRental * [decimal]0.1224, 2)) "bulk $($bulkPlan.type) $count lines: deposit-only discount and full rental tax base"

            $null = Call $billing "$bulkRoute/payment" 'POST'
            $nextBulkStart = ([DateTimeOffset]::Parse($firstBulkBill.billingPeriodEnd)).UtcDateTime
            $nextBulkEnd = $nextBulkStart.AddMonths(1)
            $nextBulkBill = Call $billing $bulkRoute 'POST' @{periodStart=$nextBulkStart.ToString('o');periodEnd=$nextBulkEnd.ToString('o')}
            $storedFirst = @($nextBulkBill.invoices | Where-Object id -eq $firstBulkBill.invoiceId)[0]
            Check ($nextBulkBill.rentalAmount -eq $expectedRental -and $nextBulkBill.subtotal -eq $expectedRental -and
                $nextBulkBill.depositAmount -eq 0 -and $nextBulkBill.discountAmount -eq 0 -and $nextBulkBill.discountPercent -eq 0 -and
                $storedFirst.totalAmount -eq $firstBulkBill.totalAmount -and $storedFirst.discountAmount -eq $firstBulkBill.discountAmount) "bulk $($bulkPlan.type) $count lines: recurring rental stays full, no default repeat deposit, prior amounts preserved"
            if ($bulkPlan.type -eq 'B' -and $count -eq 10) {
                Check ($firstBulkBill.totalAmount -eq 2525.40 -and $nextBulkBill.totalAmount -eq 2525.40 -and $bulkDeposit.collectedAmount -eq 3750) '10-line Broadband: deposit receipt 3750 separate from each service invoice 2525.40'
            }
            if ($bulkPlan.type -eq 'B' -and $count -eq 51) {
                Check ($firstBulkBill.totalAmount -eq 12879.54 -and $nextBulkBill.totalAmount -eq 12879.54) '51-line Broadband waives only deposit, never recurring rental'
            }
        }
    }

    # The last matrix account is Landline with 51 lines and an unpaid recurring bill of $7,155.30.
    # Usage/equipment are charged in full, and carried debt is not discounted or taxed again.
    $usageBulkStart = ([DateTimeOffset]::Parse($nextBulkBill.billingPeriodEnd)).UtcDateTime
    $usageBulkEnd = $usageBulkStart.AddMonths(1)
    $usageBulkBill = Call $billing $bulkRoute 'POST' @{localMinutes=10;stdMinutes=2;mobileMinutes=3;equipmentFee=10.25;periodStart=$usageBulkStart.ToString('o');periodEnd=$usageBulkEnd.ToString('o')}
    Check ($usageBulkBill.callUsageAmount -eq 14.50 -and $usageBulkBill.equipmentFee -eq 10.25 -and
        $usageBulkBill.subtotal -eq 6399.75 -and $usageBulkBill.taxAmount -eq 783.33 -and
        $usageBulkBill.previousDueBalance -eq 7155.30 -and $usageBulkBill.totalAmount -eq 14338.38 -and
        $usageBulkBill.discountAmount -eq 0) 'bulk never discounts usage, equipment or carried debt; prior debt is not taxed twice'

    # Advance Payments feature completely removed -> /advances and /customer/advances return 404
    $null = Call $billing '/advances' 'GET' $null 404
    $null = Call $regClient '/customer/advances' 'GET' $null 404
    Check $true 'removed /advances and /customer/advances endpoints return 404'

    . (Join-Path $PSScriptRoot 'deposit-scenarios.ps1')
    . (Join-Path $PSScriptRoot 'payment-history-scenarios.ps1')

    # 16. Isolated server2 ($Port + 1): Reserved/Duplicate Register, SUSPENDED Customer & Deactivated Employee Blocking + Reactivation
    $data2 = Join-Path $project ('data/smoke-' + [Guid]::NewGuid().ToString('N'))
    New-Item -Path $data2 -ItemType Directory | Out-Null
    $origin2 = "http://127.0.0.1:$($Port + 1)"
    $env:ConnectionStrings__Demo = "Data Source=$(Join-Path $data2 'smoke.db');Foreign Keys=True"
    $server2 = Start-Process -FilePath $dotnet -ArgumentList @("`"$dll`"", '--demo', '--urls', $origin2) `
        -WorkingDirectory (Join-Path $project 'Nexus.Api') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $data2 'server.log') -RedirectStandardError (Join-Path $data2 'error.log')
    $ready2 = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($server2.HasExited) { throw "Server2 exited. See $data2." }
        try {
            $response2 = Invoke-WebRequest "$origin2/api/session" -TimeoutSec 1 -UseBasicParsing
            if ($response2.StatusCode -eq 200) { $ready2 = $true; break }
        } catch { Start-Sleep -Milliseconds 400 }
    }
    Check $ready2 'isolated server2 ready for suspension and deactivation tests'
    $origin = $origin2

    $admin2 = SignIn 'Admin'
    $retail2 = SignIn 'Retail'
    $suspReg = Call $retail2 '/customers' 'POST' @{name='Susp Test Customer';phone='0900000088';address='88 Suspend St';cityCode='101';customerType='Individual';createPortalLogin=$true} 201
    $suspReg2 = Call $retail2 '/customers' 'POST' @{name='Susp Test Customer';phone='0900000087';address='87 Dup St';cityCode='101';customerType='Individual';createPortalLogin=$true} 201
    $null = Call $retail2 '/customers' 'POST' @{name='Dup Indiv Phone';phone='0900000088';address='89 Dup St';cityCode='101';customerType='Individual'} 409
    $corpDup1 = Call $retail2 '/customers' 'POST' @{name='Corp Hotline A';phone='0900000088';address='90 Corp St';cityCode='101';customerType='Corporate'} 201
    $corpDup2 = Call $retail2 '/customers' 'POST' @{name='Corp Hotline B';phone='0900000088';address='91 Corp St';cityCode='101';customerType='Corporate'} 201
    $null = Call $retail2 "/customers/$($suspReg2.id)" 'PUT' @{name='Susp Test Customer';phone='0900000088';address='87 Dup St';cityCode='101';customerType='Individual'} 409
    $null = Call $retail2 "/customers/$($corpDup1.id)" 'PUT' @{name='Corp Hotline A';phone='0900000088';address='90 Corp St';cityCode='101';customerType='Individual'} 409
    $wsCustType = Call $retail2 "/customers/$($corpDup1.id)" 'PUT' @{name='Corp Hotline A';phone='0900000088';address='90 Corp St';cityCode='101';customerType='   '} 200
    $null = Call $retail2 '/customers' 'POST' @{name='Legacy Res Type';phone='0900000085';address='85 Legacy St';cityCode='101';customerType='Residential'} 400
    $null = Call $retail2 "/customers/$($corpDup1.id)" 'PUT' @{name='Corp Hotline A';phone='0900000088';address='90 Corp St';cityCode='101';customerType='InvalidType'} 400
    Check ($corpDup1.id -gt 0 -and $corpDup2.id -gt 0 -and $wsCustType.customerType -eq 'Corporate') 'Individual phone uniqueness enforced across POST/PUT (409), whitespace CustomerType preserved, invalid/Residential rejected (400)'
    $suspUsername = $suspReg.portalUsername
    $suspPassword = $suspReg.temporaryPassword
    Check ($suspUsername -eq 'susp.test.customer' -and $suspReg2.portalUsername -eq 'susp.test.customer.2') 'duplicate customer names auto-deduplicate portal usernames cleanly'

    # Guarded customer portal password reset (Retail allowed before user change; blocked with 403 after change; Admin always allowed)
    $noLoginTarget2 = Call $retail2 '/customers' 'POST' @{name='Reset Target NoLogin';phone='0900000086';address='86 Target St';cityCode='101';customerType='Individual'} 201
    $null = Call $admin2 "/customers/$($noLoginTarget2.id)/portal-login/reset-password" 'POST' $null 404
    $null = Call $admin2 '/customers/999999/portal-login/reset-password' 'POST' $null 404
    $listedReg2Before = @(Call $retail2 "/customers?q=$($suspReg2.code)")[0]
    Check ($listedReg2Before.portalPasswordChangedByUser -eq $false) 'newly provisioned customer reports temporary password status'
    $retailResetRes = Call $retail2 "/customers/$($suspReg2.id)/portal-login/reset-password" 'POST' $null 200
    Check ($retailResetRes.username -eq $suspReg2.portalUsername -and $retailResetRes.temporaryPassword -ne $suspReg2.temporaryPassword) 'Retail can re-issue temporary password before customer changes it'
    $reg2Client = SignIn 'Customer' $suspReg2.portalUsername $retailResetRes.temporaryPassword
    $null = Call $reg2Client '/customer/password' 'POST' @{currentPassword=$retailResetRes.temporaryPassword;newPassword='CustomSmokePass!2026'} 204
    $listedReg2After = @(Call $retail2 "/customers?q=$($suspReg2.code)")[0]
    Check ($listedReg2After.portalPasswordChangedByUser -eq $true) 'customer self-service password change flips portalPasswordChangedByUser to true'
    $null = Call $retail2 "/customers/$($suspReg2.id)/portal-login/reset-password" 'POST' $null 403
    $adminResetRes = Call $admin2 "/customers/$($suspReg2.id)/portal-login/reset-password" 'POST' $null 200
    $null = Call $reg2Client '/customer/profile' 'GET' $null 401
    $listedReg2AdminReset = @(Call $admin2 "/customers?q=$($suspReg2.code)")[0]
    $null = SignIn 'Customer' $suspReg2.portalUsername $adminResetRes.temporaryPassword
    Check ($adminResetRes.temporaryPassword -ne 'CustomSmokePass!2026' -and $listedReg2AdminReset.portalPasswordChangedByUser -eq $false) 'Retail reset blocked (403) after customer change while Admin reset revokes stale cookie (401) and clears flag'

    $suspClient = SignIn 'Customer' $suspUsername $suspPassword
    # Suspend Customer -> existing cookie mutations blocked (403), fresh login rejected (403)
    $null = Call $retail2 "/customers/$($suspReg.id)" 'PUT' @{name='Susp Test Customer';phone='0900000088';address='88 Suspend St';cityCode='101';status='SUSPENDED'}
    $suspProfileRead = Call $suspClient '/customer/profile'
    Check ($suspProfileRead.status -eq 'SUSPENDED') 'suspended customer can still read profile status'
    $null = Call $suspClient '/customer/profile' 'PUT' @{name='Blocked';phone='0900000088';address='88 Suspend St';cityCode='101'} 403
    $null = Call $suspClient '/customer/password' 'POST' @{currentPassword=$suspPassword;newPassword='BlockedSuspPass!2026'} 403
    $null = Call $suspClient '/customer/queries' 'POST' @{subject='Blocked';category='General';question='Should fail'} 403
    $guest2 = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $guest2.Token = (Call $guest2 '/session').csrfToken
    $null = Call $guest2 '/login' 'POST' @{username=$suspUsername;password=$suspPassword} 403
    $null = Call $admin2 "/customers/$($suspReg.id)/portal-login/reset-password" 'POST' $null 409
    Check $true 'SUSPENDED customer login rejected (403), existing mutations blocked (403), and reset-password blocked (409)'

    # Reactivate Customer -> login & mutations restored
    $null = Call $retail2 "/customers/$($suspReg.id)" 'PUT' @{name='Susp Test Customer';phone='0900000088';address='88 Suspend St';cityCode='101';status='ACTIVE'}
    $suspClient = SignIn 'Customer' $suspUsername $suspPassword
    $restoredQuery = Call $suspClient '/customer/queries' 'POST' @{subject='Restored';category='General';question='Account active again'} 201
    Check ($restoredQuery.status -eq 'Open') 'reactivated customer login and self-service restored'

    # Deactivate Employee -> existing cookie reads & mutations blocked (403), fresh login rejected (403)
    $custEmp = (@(Call $admin2 '/employees') | Where-Object username -eq $suspUsername)[0]
    $deactCustEmp = Call $admin2 "/employees/$($custEmp.id)" 'DELETE' $null 200
    Check ($deactCustEmp.active -eq $false) 'admin deactivated customer login employee'
    $null = Call $suspClient '/customer/profile' 'GET' $null 403
    $null = Call $suspClient '/customer/queries' 'POST' @{subject='Blocked';category='General';question='Should fail'} 403
    $null = Call $guest2 '/login' 'POST' @{username=$suspUsername;password=$suspPassword} 403
    $null = Call $admin2 "/customers/$($suspReg.id)/portal-login/reset-password" 'POST' $null 409
    Check $true 'deactivated customer employee login rejected (403), reads/mutations blocked (403), and reset-password blocked (409)'

    # Reactivate Employee via PUT /employees/{id} active = true -> login & mutations restored
    $reactCustEmp = Call $admin2 "/employees/$($custEmp.id)" 'PUT' @{displayName=$custEmp.displayName;role='Customer';active=$true}
    Check ($reactCustEmp.active -eq $true) 'admin reactivated customer login employee via active=true'
    $suspClient = SignIn 'Customer' $suspUsername $suspPassword
    $null = Call $suspClient '/customer/profile'
    $null = Call $suspClient '/customer/queries' 'POST' @{subject='Employee Restored';category='General';question='Login active again'} 201
    Check $true 'reactivated customer employee login and self-service restored'

    # Staff session immediate revocation on deactivation and role demotion (OnValidatePrincipal)
    $revStaff = Call $admin2 '/employees' 'POST' @{username='staff.revoke';displayName='Revoke Test';role='Admin';password='Nexus-Revoke-2026!'} 201
    $revSession = SignIn 'Admin' 'staff.revoke' 'Nexus-Revoke-2026!'
    $null = Call $revSession '/employees'
    $null = Call $admin2 "/employees/$($revStaff.id)" 'PUT' @{displayName='Revoke Test';role='Retail';active=$true}
    $null = Call $revSession '/employees' 'GET' $null 401
    $revSession2 = SignIn 'Retail' 'staff.revoke' 'Nexus-Revoke-2026!'
    $null = Call $admin2 "/employees/$($revStaff.id)" 'DELETE' $null 200
    $null = Call $revSession2 '/orders' 'GET' $null 401
    Check $true 'staff cookie session immediately revoked (401) on role change or deactivation'

    # 17. TechLead 8-step order workflow, reports, equipment demand & overdue filter (on isolated server3)
    $data3 = Join-Path $project ('data/smoke-' + [Guid]::NewGuid().ToString('N'))
    New-Item -Path $data3 -ItemType Directory | Out-Null
    $origin3 = "http://127.0.0.1:$($Port + 2)"
    $env:ConnectionStrings__Demo = "Data Source=$(Join-Path $data3 'smoke.db');Foreign Keys=True"
    $server3 = Start-Process -FilePath $dotnet -ArgumentList @("`"$dll`"", '--demo', '--urls', $origin3) `
        -WorkingDirectory (Join-Path $project 'Nexus.Api') -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $data3 'server.log') -RedirectStandardError (Join-Path $data3 'error.log')
    $ready3 = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($server3.HasExited) { throw "Server3 exited. See $data3." }
        try {
            $response3 = Invoke-WebRequest "$origin3/api/session" -TimeoutSec 1 -UseBasicParsing
            if ($response3.StatusCode -eq 200) { $ready3 = $true; break }
        } catch { Start-Sleep -Milliseconds 400 }
    }
    Check $ready3 'isolated server3 ready for TechLead 8-step workflow tests'
    $origin = $origin3
    $admin = SignIn 'Admin'
    $retail = SignIn 'Retail'
    $technical = SignIn 'Technical'
    $billing = SignIn 'Billing'
    $guest = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $guest.Token = (Call $guest '/session').csrfToken
    $customer = (@(Call $retail '/customers') | Select-Object -First 1)
    $bb = @((Call $retail '/plans') | Where-Object name -eq 'BB Basic')[0]
    . (Join-Path $PSScriptRoot 'techlead-workflow-scenarios.ps1')

    $passed = $true
    Write-Host 'Smoke suite passed.'
} catch {
    Write-Host "Logs and isolated test data are in $data $(if ($data2) { "and $data2" }) $(if ($data3) { "and $data3" })"
    throw
} finally {
    $env:ConnectionStrings__Demo = $previousConnection
    $env:Logging__EventLog__LogLevel__Default = $previousEventLogLevel
    if ($server -and !$server.HasExited) {
        Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
        $null = $server.WaitForExit(3000)
    }
    if ($server2 -and !$server2.HasExited) {
        Stop-Process -Id $server2.Id -Force -ErrorAction SilentlyContinue
        $null = $server2.WaitForExit(3000)
    }
    if ($server3 -and !$server3.HasExited) {
        Stop-Process -Id $server3.Id -Force -ErrorAction SilentlyContinue
        $null = $server3.WaitForExit(3000)
    }
    if ($passed) {
        Remove-SmokeData $data
        Remove-SmokeData $data2
        Remove-SmokeData $data3
    }
}
