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
$passed = $false

function Check($condition, [string]$label) {
    if (!$condition) { throw "FAIL $label" }
    Write-Host "PASS $label"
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
    } catch [System.Net.WebException] {
        $response = $_.Exception.Response
        if ($null -ne $response) {
            $statusCode = [int]$response.StatusCode
            $stream = $response.GetResponseStream()
            if ($null -ne $stream) {
                $reader = New-Object System.IO.StreamReader($stream)
                $content = $reader.ReadToEnd()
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

function Collect-OrderDeposit($client, [string]$code) {
    $deposit = Call $client "/deposits/$code"
    if ($deposit.remainingToCollect -gt 0) {
        return Call $client "/deposits/$code/collections" 'POST' @{
            amount=$deposit.remainingToCollect;operationId=[Guid]::NewGuid().ToString();method='Cash';
            reference=('SMOKE-' + [Guid]::NewGuid().ToString('N'));note='Fictitious test deposit receipt'
        }
    }
    return $deposit
}

try {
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
    $billing = SignIn 'Billing'
    $employees = @(Call $admin '/employees')
    Check ($employees.Count -eq 6 -and (@($employees | Where-Object { $_.username -eq 'customer.demo' -and $_.role -eq 'Customer' -and $_.customerId -eq 1 }).Count -eq 1) -and (@($employees | Where-Object { $_.username -eq 'techlead.demo' -and $_.role -eq 'TechLead' }).Count -eq 1)) 'admin employee list includes seeded customer.demo and techlead.demo'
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
    $product = Call $technical '/products' 'POST' @{name='Temporary modem';description='Smoke';active=$true;quantityInStock=1;replacementPrice=40} 201
    $product = Call $technical "/products/$($product.id)" 'PUT' @{name='Updated modem';description='Smoke';active=$true;quantityInStock=1;replacementPrice=45}
    Check (@(Call $technical '/products' | Where-Object id -eq $product.id).Count -eq 1) 'technical can read/create/update products'
    $null = Call $technical "/products/$($product.id)" 'DELETE' $null 403
    $null = Call $admin "/products/$($product.id)" 'DELETE' $null 204
    Check ((Call $admin '/products' | Where-Object id -eq $product.id).active -eq $false) 'product create, edit and archive (admin-only delete)'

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
    $null = Call $technical "$route/connection" 'POST' $null 409
    $null = Call $retail "$route/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true} 403
    $pending = @(Call $technical '/orders?status=Pending')
    Check ($pending[0].code -eq $order.code) 'Technical Pending queue and transition guards'
    $assessed = Call $technical "$route/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true}
    Check ($assessed.status -eq 'Feasible') 'feasible assessment'
    $null = Collect-OrderDeposit $retail $order.code
    $connected = Call $technical "$route/connection" 'POST' $null 201
    $again = Call $technical "$route/connection" 'POST'
    Check ($connected.status -eq 'Connected' -and $connected.accountId -ceq 'B101000000000004' -and
        $again.accountId -eq $connected.accountId) 'Connected, Account ID and safe activation retry'
    $tracking = Call $retail "$route"
    $found = @(Call $retail "/orders?code=$($order.code)")
    Check (($tracking.history.status -join ',') -eq 'Pending,Feasible,Connected' -and $found[0].accountId -eq $connected.accountId) 'Retail order search and audit history'
    $public = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $publicOrder = Call $public "/public/track/order/$($order.code)"
    $publicAccount = Call $public "/public/track/account/$($connected.accountId)"
    Check ($publicOrder.id -eq $order.code -and $publicOrder.accountId -eq $connected.accountId -and
        $publicAccount.id -eq $connected.accountId -and $publicAccount.orderId -eq $order.code -and
        $publicAccount.status -eq 'Active' -and -not $publicAccount.PSObject.Properties['dueAmount']) 'public order and account tracking excludes debt'
    Check (!$publicOrder.customerName -and !$publicOrder.route -and !$publicAccount.customerName -and !$publicAccount.route) 'public tracking omits subscriber name and address'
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
    $publicAfterBill = Call $public "/public/track/account/$($connected.accountId)"
    Check (-not $publicAfterBill.PSObject.Properties['dueAmount'] -and -not $publicAfterBill.PSObject.Properties['totalAmount'] -and
        -not $publicAfterBill.PSObject.Properties['paidAmount']) 'B04 public tracking never returns invoice balances even when debt exists'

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

    # Retail in-store partial payment collection
    $partialInput = @{amount=100;note='Cash payment at outlet';operationId=[Guid]::NewGuid().ToString();invoiceId=$bill.invoiceId}
    $partialPay = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' $partialInput
    Check ($partialPay.status -eq 'PartiallyPaid' -and $partialPay.paidAmount -eq 100 -and $partialPay.dueAmount -eq 152.54) 'Retail partial in-store payment collection'
    $partialReplay = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' $partialInput
    Check ($partialReplay.paidAmount -eq 100 -and $partialReplay.payments.Count -eq 1 -and $partialReplay.payments[0].id -eq $partialPay.payments[0].id) 'B03 retail partial retry preserves one payment'
    $null = Call $billing "$billingRoute/payment" 'POST' $partialInput 409
    $changedPartial = $partialInput.Clone(); $changedPartial.amount = 101
    $null = Call $retail "/retail/billing/accounts/$($connected.accountId)/payment" 'POST' $changedPartial 409

    # Settle remaining balance by Billing
    $settlementInput = @{operationId=[Guid]::NewGuid().ToString();invoiceId=$bill.invoiceId}
    $paid = Call $billing "$billingRoute/payment" 'POST' $settlementInput
    $paidAgain = Call $billing "$billingRoute/payment" 'POST' $settlementInput
    $billAgain = Call $billing $billingRoute 'POST'
    $stored = Call $billing $billingRoute
    Check ($paid.status -eq 'Paid' -and $paid.paidAt -and $paidAgain.paidAt -eq $paid.paidAt -and
        $billAgain.paidAt -eq $paid.paidAt -and $stored.paidAt -eq $paid.paidAt -and $stored.dueAmount -eq 0) 'payment persists and create/payment retries preserve the original record'

    $dialRequest = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$dial.id;hasNexusLandline=$false} 201
    $dialOrder = Call $retail "/requests/$($dialRequest.id)/confirm" 'POST' $null 201
    $dialRoute = "/orders/$($dialOrder.code)"
    $null = Call $technical "$dialRoute/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true} 400
    $null = Call $technical "$dialRoute/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true;landlineFeasible=$false} 400
    $rejected = Call $technical "$dialRoute/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true;landlineFeasible=$false;note='No line available.'}
    $null = Call $technical "$dialRoute/connection" 'POST' $null 409
    $null = Call $retail "$dialRoute/feedback" 'POST' @{rating=5;comment='Too early'} 409
    Check ($rejected.status -eq 'NotFeasible' -and $dialOrder.code -ceq 'D0000000005') 'Dial-up landline check, rejection and second serial'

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

    # 4. Vendor Payments
    $paymentPayload = @{purchaseOrderId=$po.id;amount=700.00;method='BankTransfer';reference='VCB-SMOKE-01';note='Partial payment for PO'}
    $payment = Call $admin '/admin/vendor-payments' 'POST' $paymentPayload 201
    Check ($payment.paymentNumber -like 'VP-*' -and $payment.amount -eq 700.00 -and $payment.method -eq 'BankTransfer') 'vendor payment recorded'
    $poAfterPay = (Call $admin '/admin/purchases' | Where-Object id -eq $po.id)
    Check ($poAfterPay.paidAmount -eq 700.00 -and $poAfterPay.paymentStatus -eq 'PartiallyPaid') 'purchase order paidAmount and PartiallyPaid status updated'
    # Payment exceeding remaining balance rejected
    $null = Call $admin '/admin/vendor-payments' 'POST' @{purchaseOrderId=$po.id;amount=600.00;method='Cash'} 400
    Check $true 'payment exceeding remaining balance ($500) rejected'

    # 5. Technical Equipment Allocation & Stock Decrement
    $equipStock = Call $technical '/technical/equipment'
    Check (@($equipStock).Count -ge 4) 'technical equipment stock overview'
    $stockItem = $equipStock | Where-Object id -eq $invProduct.id
    Check ($stockItem.quantityInStock -eq 30 -and $stockItem.pendingAllocations -eq 0) 'technical equipment reflects current stock and per-SKU pendingAllocations = 0'
    $equipSummary = Call $technical '/technical/equipment/summary'
    Check ($equipSummary.pendingFeasibleOrders -ge 0) 'technical equipment summary returns global pending feasible orders'
    $null = Call $retail '/technical/equipment/summary' 'GET' $null 403

    # Create new order, assess Feasible, and activate with equipment allocation
    $equipRequest = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false} 201
    $equipOrder = Call $retail "/requests/$($equipRequest.id)/confirm" 'POST' $null 201
    $equipRoute = "/orders/$($equipOrder.code)"
    $null = Call $technical "$equipRoute/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true}
    $null = Collect-OrderDeposit $retail $equipOrder.code
    $equipConnected = Call $technical "$equipRoute/connection" 'POST' @{productId=$invProduct.id} 201
    Check ($equipConnected.status -eq 'Connected' -and $equipConnected.assignedProductId -eq $invProduct.id) 'connection activated with equipment allocation'
    $productAfterAllocation = (Call $admin '/products' | Where-Object id -eq $invProduct.id)
    Check ($productAfterAllocation.quantityInStock -eq 29) 'product stock automatically decremented on connection allocation (30 - 1 = 29)'

    # Verify ConnectionCount > 1 stock check and multi-unit decrement
    $bulkEquipProd = Call $technical '/products' 'POST' @{name='Smoke Bulk ONT';description='Multi-unit stock test';active=$true;quantityInStock=1;replacementPrice=50} 201
    $bulkReq = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=2} 201
    $bulkOrder = Call $retail "/requests/$($bulkReq.id)/confirm" 'POST' $null 201
    $null = Call $technical "/orders/$($bulkOrder.code)/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true}
    $null = Collect-OrderDeposit $retail $bulkOrder.code
    $null = Call $technical "/orders/$($bulkOrder.code)/connection" 'POST' @{productId=$bulkEquipProd.id} 400
    $null = Call $technical "/products/$($bulkEquipProd.id)" 'PUT' @{name='Smoke Bulk ONT';description='Multi-unit stock test';active=$true;quantityInStock=5;replacementPrice=50}
    $bulkConn = Call $technical "/orders/$($bulkOrder.code)/connection" 'POST' @{productId=$bulkEquipProd.id} 201
    Check ($bulkConn.status -eq 'Connected' -and ((Call $technical '/products' | Where-Object id -eq $bulkEquipProd.id).quantityInStock -eq 3)) 'ConnectAsync enforces and decrements stock by ConnectionCount (5 - 2 = 3)'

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

    $suspendedConn = Call $technical "/technical/connections/$($equipConnected.accountId)/suspend" 'POST' @{reason='Scheduled fiber line maintenance'}
    Check ($suspendedConn.status -eq 'TemporarilyInactive' -and $suspendedConn.suspendReason -eq 'Scheduled fiber line maintenance' -and $suspendedConn.suspendedAt) 'connection suspended to TemporarilyInactive'

    $reactivatedConn = Call $technical "/technical/connections/$($equipConnected.accountId)/reactivate" 'POST'
    Check ($reactivatedConn.status -eq 'Active' -and !$reactivatedConn.suspendReason) 'connection reactivated to Active'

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
    $approvedPlanChange = Call $technical "/plan-changes/$($planChangeReq.id)/approve" 'POST'
    Check ($approvedPlanChange.status -eq 'Approved' -and $approvedPlanChange.reviewedAt) 'plan change request approved by Technical'

    # Terminate connection and verify security deposit refund calculation and disbursement
    $terminatedConn = Call $technical "/technical/connections/$($equipConnected.accountId)/terminate" 'POST' @{note='Subscriber relocated outside coverage'}
    Check ($terminatedConn.status -eq 'PermanentlyInactive' -and $terminatedConn.refundStatus -eq 'Pending' -and $terminatedConn.refundAmount -eq 500.00) 'connection permanently terminated with security deposit refund calculated'
    $refundedView = Call $billing "/deposits/$($equipOrder.code)/refunds" 'POST' @{amount=500;operationId=[Guid]::NewGuid().ToString();method='Cheque';reference='CHEQUE-1001';note='Withdrawal refund'}
    Check ($refundedView.status -eq 'Refunded' -and $refundedView.refundedAmount -eq 500.00 -and $refundedView.balance -eq 0) 'security deposit refund disbursed'
    $null = Call $billing "/billing/accounts/$($equipConnected.accountId)/refund" 'POST' @{note='Duplicate refund'} 409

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
        '/connections', '/documents', '/plan-changes', '/queries',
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

    # 14. Self-registration (POST /api/register), immediate session & immediate login
    $regClient = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $regClient.Token = (Call $regClient '/session').csrfToken
    $regPayload = @{
        name = 'Smoke Customer Reg'
        phone = '0900000099'
        address = '99 Customer Ave'
        cityCode = '101'
        username = 'cust.reg.smoke'
        password = 'Nexus-Cust-2026!'
        email = 'cust.reg@example.com'
        contactPerson = 'Smoke Contact'
        customerType = 'Individual'
    }
    $regResult = Call $regClient '/register' 'POST' $regPayload 201
    Check ($regResult.customerId -gt 0 -and $regResult.customerCode -match '^CUS-\d{6}$' -and $regResult.username -eq 'cust.reg.smoke' -and $regResult.role -eq 'Customer') 'POST /api/register returns 201 with active customer identity'
    $regSession = Call $regClient '/session'
    Check ($regSession.role -eq 'Customer' -and $regSession.username -eq 'cust.reg.smoke' -and $regSession.customerId -eq $regResult.customerId -and $regSession.customerCode -eq $regResult.customerCode) 'registered customer is immediately signed into session'
    $regClient.Token = $regSession.csrfToken
    $regLoginClient = SignIn 'Customer' 'cust.reg.smoke' 'Nexus-Cust-2026!'
    $null = Call $regLoginClient '/customer/profile'
    Check $true 'newly registered customer can explicitly sign in immediately'

    # 15. Customer Portal self-service workflows + IDOR protection
    $custProfile = Call $regClient '/customer/profile'
    Check ($custProfile.username -eq 'cust.reg.smoke' -and $custProfile.status -eq 'ACTIVE') 'customer profile read'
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
    Check ($updatedProfile.name -eq 'Smoke Customer Updated' -and $updatedProfile.status -eq 'ACTIVE') 'customer profile update preserves ACTIVE status against self-escalation'

    $custReq = Call $regClient '/customer/requests' 'POST' @{planId=$bb.id;hasNexusLandline=$false;connectionCount=1} 201
    $custReqs = @(Call $regClient '/customer/requests')
    Check (@($custReqs | Where-Object id -eq $custReq.id).Count -eq 1) 'customer self-service request creation and listing'

    $custOrder = Call $retail "/requests/$($custReq.id)/confirm" 'POST' $null 201
    $null = Call $regClient "/customer/orders/$($custOrder.code)/feedback" 'POST' @{rating=5;comment='Too early'} 409
    $null = Call $technical "/orders/$($custOrder.code)/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true}
    $null = Collect-OrderDeposit $retail $custOrder.code
    $custConnOrder = Call $technical "/orders/$($custOrder.code)/connection" 'POST' $null 201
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

    # Billing & online payment (Channel = CustomerPortal)
    $null = Call $billing "/billing/accounts/$custAccountId" 'POST'
    $custBillsBefore = @(Call $regClient '/customer/billing')
    $custBill = ($custBillsBefore | Where-Object accountId -eq $custAccountId)[0]
    Check ($custBill.status -eq 'Unpaid' -and $custBill.dueAmount -gt 0) 'customer billing view shows unpaid invoice'
    $onlineInput = @{invoiceId=$custBill.invoiceId;amount=100.00;note='Online partial payment';operationId=[Guid]::NewGuid().ToString()}
    $onlinePartial = Call $regClient "/customer/billing/$custAccountId/payments" 'POST' $onlineInput 201
    $onlineReplay = Call $regClient "/customer/billing/$custAccountId/payments" 'POST' $onlineInput 201
    Check ($onlineReplay.paidAmount -eq 100 -and $onlineReplay.payments.Count -eq 1) 'B03 customer payment retry shares the original receipt'
    Check ($onlinePartial.status -eq 'PartiallyPaid' -and (@($onlinePartial.payments | Where-Object channel -eq 'CustomerPortal').Count -eq 1)) 'customer online partial payment uses CustomerPortal channel'
    $onlineFull = Call $regClient "/customer/billing/$custAccountId/payments" 'POST' @{note='Online full settlement'} 201
    Check ($onlineFull.status -eq 'Paid' -and $onlineFull.dueAmount -eq 0) 'customer online full settlement marks invoice Paid'

    # Self-service plan change + Technical approval
    $custPlanChange = Call $regClient '/customer/plan-changes' 'POST' @{connectionId=$custConn.id;targetPlanId=$newBbPlan.id;note='Upgrade via portal'} 201
    $null = Call $regClient '/customer/plan-changes' 'POST' @{connectionId=$custConn.id;targetPlanId=$newBbPlan.id;note='Dup'} 409
    $custPlanChanges = @(Call $regClient '/customer/plan-changes')
    Check (@($custPlanChanges | Where-Object id -eq $custPlanChange.id).Count -eq 1) 'customer plan change created and listed'
    $approvedCustPc = Call $technical "/plan-changes/$($custPlanChange.id)/approve" 'POST'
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
            $null = Call $technical "/orders/$($bulkTestOrder.code)/assessment" 'POST' @{distanceOk=$true;serverAvailable=$true}
            $bulkDeposit = Collect-OrderDeposit $retail $bulkTestOrder.code
            $bulkTestConnection = Call $technical "/orders/$($bulkTestOrder.code)/connection" 'POST' $null 201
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
            $bulkNextStart = [DateTime]::Parse($firstBulkBill.billingPeriodEnd).ToUniversalTime()
            $nextBulkBill = Call $billing $bulkRoute 'POST' @{periodStart=$bulkNextStart.ToString('o');periodEnd=$bulkNextStart.AddMonths(1).ToString('o')}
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
    $usageBulkStart = [DateTime]::Parse($nextBulkBill.billingPeriodEnd).ToUniversalTime()
    $usageBulkBill = Call $billing $bulkRoute 'POST' @{localMinutes=10;stdMinutes=2;mobileMinutes=3;equipmentFee=10.25;periodStart=$usageBulkStart.ToString('o');periodEnd=$usageBulkStart.AddMonths(1).ToString('o')}
    Check ($usageBulkBill.callUsageAmount -eq 14.50 -and $usageBulkBill.equipmentFee -eq 10.25 -and
        $usageBulkBill.subtotal -eq 6399.75 -and $usageBulkBill.taxAmount -eq 783.33 -and
        $usageBulkBill.previousDueBalance -eq 7155.30 -and $usageBulkBill.totalAmount -eq 14338.38 -and
        $usageBulkBill.discountAmount -eq 0) 'bulk never discounts usage, equipment or carried debt; prior debt is not taxed twice'

    . (Join-Path $PSScriptRoot 'deposit-scenarios.ps1')
    . (Join-Path $PSScriptRoot 'advance-scenarios.ps1')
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
    $suspRegClient = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $suspRegClient.Token = (Call $suspRegClient '/session').csrfToken
    $null = Call $suspRegClient '/register' 'POST' @{name='Reserved';phone='0900000077';address='1 Way';cityCode='101';username='cus-1';password='Nexus-Cust-2026!'} 400
    $suspReg = Call $suspRegClient '/register' 'POST' @{name='Susp Test Customer';phone='0900000088';address='88 Suspend St';cityCode='101';username='cust.susp.smoke';password='Nexus-Cust-2026!'} 201
    $dupRegClient = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $dupRegClient.Token = (Call $dupRegClient '/session').csrfToken
    $null = Call $dupRegClient '/register' 'POST' @{name='Dup User';phone='0900000087';address='87 Dup St';cityCode='101';username='cust.susp.smoke';password='Nexus-Cust-2026!'} 409
    Check $true 'reserved cus-1 (400) and duplicate username (409) rejected on /register'

    $suspClient = SignIn 'Customer' 'cust.susp.smoke' 'Nexus-Cust-2026!'
    # Suspend Customer -> existing cookie mutations blocked (403), fresh login rejected (403)
    $null = Call $retail2 "/customers/$($suspReg.customerId)" 'PUT' @{name='Susp Test Customer';phone='0900000088';address='88 Suspend St';cityCode='101';status='SUSPENDED'}
    $suspProfileRead = Call $suspClient '/customer/profile'
    Check ($suspProfileRead.status -eq 'SUSPENDED') 'suspended customer can still read profile status'
    $null = Call $suspClient '/customer/profile' 'PUT' @{name='Blocked';phone='0900000088';address='88 Suspend St';cityCode='101'} 403
    $null = Call $suspClient '/customer/requests' 'POST' @{planId=$bb.id;hasNexusLandline=$false;connectionCount=1} 403
    $null = Call $suspClient '/customer/queries' 'POST' @{subject='Blocked';category='General';question='Should fail'} 403
    $guest2 = @{ Cookies = (New-Object Microsoft.PowerShell.Commands.WebRequestSession); Token = $null }
    $guest2.Token = (Call $guest2 '/session').csrfToken
    $null = Call $guest2 '/login' 'POST' @{username='cust.susp.smoke';password='Nexus-Cust-2026!'} 403
    Check $true 'SUSPENDED customer login rejected (403) and existing session mutations blocked (403)'

    # Reactivate Customer -> login & mutations restored
    $null = Call $retail2 "/customers/$($suspReg.customerId)" 'PUT' @{name='Susp Test Customer';phone='0900000088';address='88 Suspend St';cityCode='101';status='ACTIVE'}
    $suspClient = SignIn 'Customer' 'cust.susp.smoke' 'Nexus-Cust-2026!'
    $restoredQuery = Call $suspClient '/customer/queries' 'POST' @{subject='Restored';category='General';question='Account active again'} 201
    Check ($restoredQuery.status -eq 'Open') 'reactivated customer login and self-service restored'

    # Deactivate Employee -> existing cookie reads & mutations blocked (403), fresh login rejected (403)
    $custEmp = (@(Call $admin2 '/employees') | Where-Object username -eq 'cust.susp.smoke')[0]
    $deactCustEmp = Call $admin2 "/employees/$($custEmp.id)" 'DELETE' $null 200
    Check ($deactCustEmp.active -eq $false) 'admin deactivated customer login employee'
    $null = Call $suspClient '/customer/profile' 'GET' $null 403
    $null = Call $suspClient '/customer/queries' 'POST' @{subject='Blocked';category='General';question='Should fail'} 403
    $null = Call $guest2 '/login' 'POST' @{username='cust.susp.smoke';password='Nexus-Cust-2026!'} 403
    Check $true 'deactivated customer employee login rejected (403) and existing session reads/mutations blocked (403)'

    # Reactivate Employee via PUT /employees/{id} active = true -> login & mutations restored
    $reactCustEmp = Call $admin2 "/employees/$($custEmp.id)" 'PUT' @{displayName=$custEmp.displayName;role='Customer';active=$true}
    Check ($reactCustEmp.active -eq $true) 'admin reactivated customer login employee via active=true'
    $suspClient = SignIn 'Customer' 'cust.susp.smoke' 'Nexus-Cust-2026!'
    $null = Call $suspClient '/customer/profile'
    $null = Call $suspClient '/customer/queries' 'POST' @{subject='Employee Restored';category='General';question='Login active again'} 201
    Check $true 'reactivated customer employee login and self-service restored'

    # 17. Isolated server3 ($Port + 2): Full Tech-Lead Survey, Photo Evidence, Cable Surcharge & Installation Handover Workflow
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
    Check $ready3 'isolated server3 ready for Tech-Lead workflow test'
    $origin = $origin3

    Add-Type -AssemblyName System.Net.Http
    function Post-Multipart($client, [string]$path, [hashtable]$fields, [string]$fileField, [string]$fileName, [byte[]]$fileBytes, [int]$expected = 200) {
        $handler = New-Object System.Net.Http.HttpClientHandler
        $handler.CookieContainer = New-Object System.Net.CookieContainer
        foreach ($cookie in $client.Cookies.Cookies.GetCookies([Uri]$origin)) {
            $handler.CookieContainer.Add([Uri]$origin, $cookie)
        }
        $http = New-Object System.Net.Http.HttpClient($handler)
        try {
            $mp = New-Object System.Net.Http.MultipartFormDataContent
            foreach ($k in $fields.Keys) {
                $sc = New-Object System.Net.Http.StringContent([string]$fields[$k], [System.Text.Encoding]::UTF8)
                $mp.Add($sc, $k)
            }
            if ($null -ne $fileBytes) {
                $fc = New-Object System.Net.Http.ByteArrayContent(,$fileBytes)
                $fc.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse('image/png')
                $mp.Add($fc, $fileField, $fileName)
            }
            $reqMsg = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, "$origin/api$path")
            $reqMsg.Content = $mp
            if ($client.Token) { $reqMsg.Headers.Add('X-CSRF-Token', $client.Token) }
            $resp = $http.SendAsync($reqMsg).GetAwaiter().GetResult()
            $code = [int]$resp.StatusCode
            $bodyText = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            if ($code -ne $expected) {
                throw "MULTIPART POST $path returned $code, expected $expected. $bodyText"
            }
            if ($bodyText) { return ConvertFrom-Json -InputObject $bodyText }
        } finally {
            $http.Dispose()
            $handler.Dispose()
        }
    }

    $wfAdmin = SignIn 'Admin'
    $wfRetail = SignIn 'Retail'
    $wfTech = SignIn 'Technical'
    $wfLead = SignIn 'TechLead'
    $wfBill = SignIn 'Billing'
    $wfCust = Call $wfRetail '/customers' 'POST' @{name='Workflow Subscriber';phone='0900000199';address='199 TechLead Ave';cityCode='101'} 201
    $wfPlan = (@(Call $wfAdmin '/plans') | Where-Object { $_.type -eq 'B' -and $_.active })[0]
    $wfProdBefore = (@(Call $wfLead '/technical/equipment') | Where-Object { $_.active -and $_.quantityInStock -ge 1 })[0]
    $wfReq = Call $wfRetail '/requests' 'POST' @{customerId=$wfCust.id;planId=$wfPlan.id;hasNexusLandline=$false;connectionCount=1} 201
    $wfOrder = Call $wfRetail "/requests/$($wfReq.id)/confirm" 'POST' $null 201
    Check ($wfOrder.status -eq 'Pending' -and $wfOrder.upfrontPaid -eq $false -and $wfOrder.upfrontTotalAmount -gt 0) 'workflow order starts Pending with unpaid upfront total'

    $pngBytes = [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
    $surveyFields = @{
        distanceOk = 'true'; serverAvailable = 'true'; isSiteSuitable = 'true';
        needsExtraCable = 'true'; cableDistanceTier = '51_TO_100M'; estimatedCableMeters = '75';
        surveyNotes = 'Pole 75m from junction box, optical drop required.'
    }
    $null = Post-Multipart $wfTech "/technical/orders/$($wfOrder.code)/survey" $surveyFields 'evidence' 'site-check.png' $pngBytes 409
    Check $true 'technical survey blocked (409) before Retail upfront payment'

    $upfrontPaidOrder = Call $wfRetail "/orders/$($wfOrder.code)/upfront-payment" 'POST' @{method='Cash';reference="UPF-$($wfOrder.code)"}
    Check ($upfrontPaidOrder.upfrontPaid -eq $true) 'retail upfront payment (Deposit + Rental + Tax) recorded'

    $surveyed = Post-Multipart $wfTech "/technical/orders/$($wfOrder.code)/survey" $surveyFields 'evidence' 'site-check.png' $pngBytes 200
    Check ($surveyed.status -eq 'SurveySubmitted' -and $surveyed.survey.reportCode -eq "SRV-$($wfOrder.code)" -and $surveyed.survey.proposedCableFee -eq 50.00) 'technical site survey with photo evidence & 51_TO_100M tier submitted'

    $surveyImgResp = Invoke-WebRequest "$origin/api/orders/$($wfOrder.code)/survey/evidence" -WebSession $wfLead.Cookies -UseBasicParsing
    Check ($surveyImgResp.StatusCode -eq 200) 'tech-lead can inspect survey evidence photo'

    $reviewed = Call $wfLead "/techlead/orders/$($wfOrder.code)/review-survey" 'POST' @{
        approved = $true; confirmedCableTier = '51_TO_100M'; additionalMaterialFee = 10.00;
        productId = $wfProdBefore.id; serialNumber = 'SN-TL-SMOKE-001'; reviewNotes = 'Approved with outdoor splice box'
    }
    $wfProdAfterReview = (@(Call $wfLead '/technical/equipment') | Where-Object id -eq $wfProdBefore.id)[0]
    Check ($reviewed.status -eq 'ApprovedForInstall' -and $reviewed.surchargeSubtotal -eq 60.00 -and $reviewed.surchargeTaxAmount -eq 7.34 -and $reviewed.surchargeTotalAmount -eq 67.34 -and $reviewed.surchargePaid -eq $false -and $wfProdAfterReview.quantityInStock -eq ($wfProdBefore.quantityInStock - 1)) 'tech-lead confirmed surcharge ($67.34 incl. tax) and issued hardware from stock'

    $installFields = @{
        actualCableMeters = '72'; signalTestResult = 'Optical RX -17.5 dBm PASS';
        customerHandoverName = 'Workflow Subscriber'; installationNotes = 'Handed over ONT and tested fiber link.'
    }
    $installed = Post-Multipart $wfTech "/technical/orders/$($wfOrder.code)/installation" $installFields 'evidence' 'install-done.png' $pngBytes 200
    Check ($installed.status -eq 'Installed' -and $installed.installation.reportCode -eq "INS-$($wfOrder.code)") 'technical recorded installation handover report'

    $instImgResp = Invoke-WebRequest "$origin/api/orders/$($wfOrder.code)/installation/evidence" -WebSession $wfLead.Cookies -UseBasicParsing
    Check ($instImgResp.StatusCode -eq 200) 'staff can view installation evidence photo'

    $null = Call $wfLead "/techlead/orders/$($wfOrder.code)/activate" 'POST' $null 409
    Check $true 'tech-lead activation blocked (409) until post-survey surcharge is paid at Billing'

    $unpaidSurcharges = @(Call $wfBill '/billing/surcharges?paid=false')
    Check (@($unpaidSurcharges | Where-Object code -eq $wfOrder.code).Count -eq 1) 'billing sees unpaid post-survey surcharge'
    $surchargePaid = Call $wfBill "/billing/orders/$($wfOrder.code)/surcharge-payment" 'POST' @{method='BankTransfer';reference="SUR-$($wfOrder.code)"}
    Check ($surchargePaid.surchargePaid -eq $true) 'billing collected post-survey surcharge'

    $activatedWf = Call $wfLead "/techlead/orders/$($wfOrder.code)/activate" 'POST' $null 200
    $wfProdAfterActivate = (@(Call $wfLead '/technical/equipment') | Where-Object id -eq $wfProdBefore.id)[0]
    Check ($activatedWf.status -eq 'Connected' -and $activatedWf.accountId -match '^B101[0-9]{12}$' -and $wfProdAfterActivate.quantityInStock -eq $wfProdAfterReview.quantityInStock) 'tech-lead activated network after surcharge paid without double-deducting stock'

    $wfBillRecord = Call $wfBill "/billing/accounts/$($activatedWf.accountId)"
    $expectedInitTotal = [math]::Round($activatedWf.upfrontRentalAmount + $activatedWf.upfrontTaxAmount + $activatedWf.surchargeTotalAmount, 2)
    Check ($wfBillRecord.status -eq 'Paid' -and $wfBillRecord.dueAmount -eq 0 -and $wfBillRecord.paidAmount -eq $expectedInitTotal -and $wfBillRecord.payments.Count -eq 2 -and $wfBillRecord.paymentHistoryGaps.Count -eq 0) "billing immediately records settled initial invoice ($expectedInitTotal) and 2 payments (upfront + surcharge) with zero gaps"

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
