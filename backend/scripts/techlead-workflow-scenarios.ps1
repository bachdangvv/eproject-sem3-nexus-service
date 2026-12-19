# Dot-sourced by smoke.ps1 against isolated server3.
# End-to-end HTTP smoke tests for TechLead role, 8-step order workflow, Survey/Installation reports,
# Equipment Demand vs Stock, Overdue filtering, and strict RBAC enforcement.

$techLead = SignIn 'TechLead'
Check ($techLead.Token.Length -gt 0) 'TL01 techlead.demo signs in with cookie session and CSRF token'

# Create a dedicated SKU to verify demand vs stock & activation stock deduction
$tlProd = Call $admin '/products' 'POST' @{name='TechLead Workflow ONT';description='8-step smoke hardware';active=$true;quantityInStock=2;replacementPrice=80} 201
$pubEquip = @(Call $guest '/public/equipment')
$tlPubEquip = @($pubEquip | Where-Object id -eq $tlProd.id)
Check ($tlPubEquip.Count -eq 1 -and $tlPubEquip[0].inStock -eq $true -and $null -eq $tlPubEquip[0].quantityInStock) 'TL02 /api/public/equipment exposes active hardware with boolean inStock only'

# Step 1: Retail places request with selected equipment & confirms order
$tlReq = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1;requestedProductId=$tlProd.id} 201
Check ($tlReq.requestedProductId -eq $tlProd.id) 'TL03 Retail request snapshots requested equipment product'
$tlOrder = Call $retail "/requests/$($tlReq.id)/confirm" 'POST' $null 201
$tlCode = $tlOrder.code
Check ($tlOrder.status -eq 'Pending') 'TL04 confirmed order starts in Pending awaiting Stage 1 deposit'

# Verify Admin Equipment Demand reflects committed order
$demandBefore = @((Call $admin '/admin/equipment-demand') | Where-Object productId -eq $tlProd.id)[0]
Check ($demandBefore.committedQuantity -eq 1 -and $demandBefore.shortage -eq 0) 'TL05 /admin/equipment-demand tracks pre-activation hardware demand'

# Verify Available = Stock - Committed blocks overselling at Retail & flips public inStock boolean dynamically
$null = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=2;requestedProductId=$tlProd.id} 409
$scarceProd = Call $admin '/products' 'POST' @{name='Scarce Single ONT';description='1-unit stock gate check';active=$true;quantityInStock=1;replacementPrice=90} 201
$scarceReq = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1;requestedProductId=$scarceProd.id} 201
$scarceOrder = Call $retail "/requests/$($scarceReq.id)/confirm" 'POST' $null 201
$pubAfterReserve = @((Call $guest '/public/equipment') | Where-Object id -eq $scarceProd.id)[0]
$null = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1;requestedProductId=$scarceProd.id} 409
$null = Call $retail "/orders/$($scarceOrder.code)/cancel" 'POST' @{reason='Release scarce router'}
$pubAfterCancel = @((Call $guest '/public/equipment') | Where-Object id -eq $scarceProd.id)[0]
Check ($pubAfterReserve.inStock -eq $false -and $pubAfterCancel.inStock -eq $true) 'TL05b Retail blocks out-of-stock router reservation (409) and releases inStock upon cancellation'

# RBAC check: Technical cannot submit survey before Billing confirms Stage 1
$null = Call $technical "/orders/$tlCode/survey-report" 'POST' @{distanceMeters=100;distanceOk=$true;serverAvailable=$true;proposedEquipmentFee=0;proposedInstallationFee=0;siteNotes='Too early'} 409

# Step 2: Retail submits Stage 1 security deposit ($500 Broadband)
$st1 = Call $retail "/orders/$tlCode/initial-payment" 'POST' @{amount=500;operationId="smoke-tl-s1-$([Guid]::NewGuid().ToString('N').Substring(0,12))";method='Cash';reference="TL-DEP-$tlCode";note='Counter deposit'}
Check ($st1.order.status -eq 'PendingInitialBilling') 'TL06 Step 2 Retail deposit moves order to PendingInitialBilling'

# RBAC check: TechLead & Technical cannot confirm Billing Stage 1
$null = Call $techLead "/orders/$tlCode/initial-payment/confirm" 'POST' @{} 403
$null = Call $technical "/orders/$tlCode/initial-payment/confirm" 'POST' @{} 403

# Step 3: Billing confirms Stage 1 deposit -> SurveyPending
$st3 = Call $billing "/orders/$tlCode/initial-payment/confirm" 'POST' @{note='Verified deposit in bank'}
Check ($st3.order.status -eq 'SurveyPending' -and $st3.depositCollected -eq 500) 'TL07 Step 3 Billing confirms Stage 1 deposit and dispatches Technical survey'

# Step 4: Technical submits Survey Report with materials (cannot swap Retail-locked router)
$null = Call $technical "/orders/$tlCode/survey-report" 'POST' @{
    distanceMeters=140; distanceOk=$true; serverAvailable=$true; recommendedProductId=$scarceProd.id;
    proposedEquipmentFee=20; proposedInstallationFee=30; siteNotes='Attempted router swap'
} 400
Check $true 'TL08b Technical survey cannot swap Retail-locked router (400)'

$st4 = Call $technical "/orders/$tlCode/survey-report" 'POST' @{
    distanceMeters=140; distanceOk=$true; serverAvailable=$true; recommendedProductId=$tlProd.id;
    proposedEquipmentFee=20; proposedInstallationFee=30; siteNotes='Clean duct route';
    materials=@(@{itemName='Fiber Drop Cable';unit='m';quantity=50;unitPrice=1.00;note='50m outdoor drop'})
} 201
Check ($st4.order.status -eq 'SurveySubmitted' -and $st4.surveyReports.Count -eq 1) 'TL09 Step 4 Technical submits Survey Report'
$surveyMatId = $st4.surveyReports[0].materials[0].id

# RBAC & validation check: Technical cannot self-approve; duplicate material IDs return 400 (not 500)
$null = Call $technical "/orders/$tlCode/survey-report/review" 'POST' @{decision='Approved';approvedEquipmentFee=20;approvedInstallationFee=30} 403
$null = Call $techLead "/orders/$tlCode/survey-report/review" 'POST' @{
    decision='Approved'; approvedEquipmentFee=25; approvedInstallationFee=25; reviewNote='Duplicate material check';
    materials=@(@{id=$surveyMatId;approvedQuantity=10;approvedUnitPrice=1.00}, @{id=$surveyMatId;approvedQuantity=20;approvedUnitPrice=1.00})
} 400

# Step 5: Tech Lead approves survey & locks repriced surcharges ($25 equip + $25 install + $50 materials = $100 + 12.24% tax = $112.24)
$st5 = Call $techLead "/orders/$tlCode/survey-report/review" 'POST' @{
    decision='Approved'; approvedEquipmentFee=25; approvedInstallationFee=25; reviewNote='Approved with repricing';
    materials=@(@{id=$surveyMatId;approvedQuantity=50;approvedUnitPrice=1.00})
}
Check ($st5.order.status -eq 'PendingFinalBilling' -and $st5.additionalChargeSubtotal -eq 100 -and $st5.additionalChargeTax -eq 12.24 -and $st5.additionalChargeTotal -eq 112.24 -and $st5.order.hasPendingStage2Payment -eq $false) 'TL10 Step 5 Tech Lead reprices surcharges with 12.24% service tax ($112.24)'

# Step 6: Retail submits Stage 2 payment (sets hasPendingStage2Payment = true) & Billing confirms -> ReadyForInstallation
$st6Submitted = Call $retail "/orders/$tlCode/final-payment" 'POST' @{amount=112.24;operationId="smoke-tl-s2-$([Guid]::NewGuid().ToString('N').Substring(0,12))";method='BankTransfer';reference="TL-STG2-$tlCode";note='Paid Stage 2 adjustment'}
Check ($st6Submitted.order.hasPendingStage2Payment -eq $true) 'TL10b OrderView exposes hasPendingStage2Payment=true while Stage 2 awaits Billing'
$st6 = Call $billing "/orders/$tlCode/final-payment/confirm" 'POST' @{note='Stage 2 verified'}
Check ($st6.order.status -eq 'ReadyForInstallation' -and $st6.additionalChargePaid -eq 112.24 -and $st6.order.hasPendingStage2Payment -eq $false) 'TL11 Step 6 Billing confirms Stage 2 payment and dispatches installation'

# Step 7: Technical submits Installation Report with serial & delivered materials (cannot swap locked router or quantity)
$tlSerial = "SN-SMOKE-$tlCode"
$null = Call $technical "/orders/$tlCode/installation-report" 'POST' @{
    assignedProductId=$scarceProd.id; serialNumber="SN-BAD-RTR-$tlCode"; equipmentQuantity=1;
    signalTestPassed=$true; customerRepresentative='Smoke Customer Rep'; customerAccepted=$true
} 400
$null = Call $technical "/orders/$tlCode/installation-report" 'POST' @{
    assignedProductId=$tlProd.id; serialNumber="SN-BAD-QTY-$tlCode"; equipmentQuantity=2;
    signalTestPassed=$true; customerRepresentative='Smoke Customer Rep'; customerAccepted=$true
} 400
Check $true 'TL11b Technical installation cannot swap Retail-locked router or alter equipmentQuantity (400)'

$st7 = Call $technical "/orders/$tlCode/installation-report" 'POST' @{
    assignedProductId=$tlProd.id; serialNumber=$tlSerial; equipmentQuantity=1; portOrLineCode='OLT-101-P09';
    signalTestPassed=$true; measuredSpeedKbps=128; signalNote='-18 dBm verified';
    customerRepresentative='Smoke Customer Rep'; customerAccepted=$true; handoverNote='Handed over cleanly';
    materials=@(@{itemName='Fiber Drop Cable';unit='m';quantity=50;note='Installed & tested'})
} 201
Check ($st7.order.status -eq 'InstallationSubmitted' -and $st7.installationReports.Count -eq 1) 'TL12 Step 7 Technical submits Installation Report'

# RBAC check: Technical cannot self-activate installation
$null = Call $technical "/orders/$tlCode/installation-report/review" 'POST' @{decision='Approved';reviewNote='Unauthorized'} 403

# Step 8: Tech Lead approves Installation Report & Activates -> Connected + 16-char Account ID + Stock deducted
$st8 = Call $techLead "/orders/$tlCode/installation-report/review" 'POST' @{decision='Approved';reviewNote='Verified handover & activated'}
Check ($st8.order.status -eq 'Connected' -and $st8.order.accountId.Length -eq 16) 'TL13 Step 8 Tech Lead activates connection with 16-char Account ID'
$tlProdAfter = @((Call $admin '/products') | Where-Object id -eq $tlProd.id)[0]
Check ($tlProdAfter.quantityInStock -eq 1) 'TL14 Tech Lead activation deducts hardware stock atomically'

# Verify Tech Lead Overdue lifecycle filtering with dynamic dates
$tlNow = [DateTime]::UtcNow
$null = Call $billing "/billing/accounts/$($st8.order.accountId)" 'POST' @{
    periodStart = $tlNow.AddDays(-45).ToString('o')
    periodEnd = $tlNow.AddDays(-15).ToString('o')
    dueDate = $tlNow.AddDays(-2).ToString('o')
}
$overdueList = @(Call $techLead "/connections?code=$($st8.order.accountId)&overdueOnly=true")
Check ($overdueList.Count -eq 1 -and $overdueList[0].isOverdue -eq $true -and $overdueList[0].overdueAmount -gt 0) 'TL15 Tech Lead overdueOnly filter flags past-due subscriber accounts'

# Verify Customer owner workflow read vs cross-customer IDOR 404
$custDemo3 = SignIn 'Customer' 'customer.demo'
$custWf = Call $custDemo3 "/customer/orders/$tlCode/workflow"
Check ($custWf.order.code -eq $tlCode -and $custWf.additionalChargePaid -eq 112.24) 'TL16 customer.demo reads own 8-step order workflow'
$otherCustCreated = Call $retail '/customers' 'POST' @{name='Other Workflow Cust';phone='0900000188';address='88 Other St';cityCode='101';customerType='Individual';createPortalLogin=$true} 201
$otherCust3 = SignIn 'Customer' $otherCustCreated.portalUsername $otherCustCreated.temporaryPassword
$null = Call $otherCust3 "/customer/orders/$tlCode/workflow" 'GET' $null 404
Check $true 'TL17 cross-customer /customer/orders/{code}/workflow returns 404'

# Customer self-service password change (POST /api/customer/password): wrong current/same/length/blank (400), valid (204) + re-login
$otherTempPwd = $otherCustCreated.temporaryPassword
$otherNewPwd = 'Nexus-OtherNew-2026!'
$null = Call $otherCust3 '/customer/password' 'POST' @{currentPassword='WrongPassword!99';newPassword=$otherNewPwd} 400
$null = Call $otherCust3 '/customer/password' 'POST' @{currentPassword=$otherTempPwd;newPassword=$otherTempPwd} 400
$null = Call $otherCust3 '/customer/password' 'POST' @{currentPassword=$otherTempPwd;newPassword='ShortPass11'} 400
$null = Call $otherCust3 '/customer/password' 'POST' @{currentPassword=$otherTempPwd;newPassword=('A' * 129)} 400
$null = Call $otherCust3 '/customer/password' 'POST' @{currentPassword=$otherTempPwd;newPassword='            '} 400
$null = Call $otherCust3 '/customer/password' 'POST' @{currentPassword=$otherTempPwd;newPassword=$otherNewPwd} 204
$null = Call $guest '/login' 'POST' @{username=$otherCustCreated.portalUsername;password=$otherTempPwd} 401
$otherCust3 = SignIn 'Customer' $otherCustCreated.portalUsername $otherNewPwd
$null = Call $otherCust3 '/customer/profile'
Check $true 'TL17b POST /api/customer/password rejects invalid current/same/bounds/blank (400), updates password (204), invalidates old password and allows re-login'

# Terminate activated connection -> Stage 2 installation fee refund must be rejected (409)
$null = Call $technical "/technical/connections/$($st8.order.accountId)/terminate" 'POST' @{note='Terminate after activation'}
$null = Call $billing "/orders/$tlCode/final-payment/refund" 'POST' @{
    amount=50; operationId="tl-bad-ref-$([Guid]::NewGuid().ToString('N').Substring(0,12))";
    method='Cash'; reference='BAD-TERM-REF'; note='Should fail after activation'
} 409
Check $true 'TL18 Stage 2 installation charge refund blocked after connection activation and termination'

# Cancelled pre-activation order -> Stage 2 refund is idempotent on operationId replay
$cancelReq = Call $retail '/requests' 'POST' @{customerId=$customer.id;planId=$bb.id;hasNexusLandline=$false;connectionCount=1} 201
$cancelOrd = Call $retail "/requests/$($cancelReq.id)/confirm" 'POST' $null 201
$cCode = $cancelOrd.code
$null = Call $retail "/orders/$cCode/initial-payment" 'POST' @{amount=500;operationId="tl-c1-$([Guid]::NewGuid().ToString('N').Substring(0,14))";method='Cash';reference="C1-$cCode";note='Dep'}
$null = Call $billing "/orders/$cCode/initial-payment/confirm" 'POST' @{}
$null = Call $technical "/orders/$cCode/survey-report" 'POST' @{distanceMeters=60;distanceOk=$true;serverAvailable=$true;proposedEquipmentFee=50;proposedInstallationFee=50;siteNotes='OK'} 201
$null = Call $techLead "/orders/$cCode/survey-report/review" 'POST' @{decision='Approved';approvedEquipmentFee=50;approvedInstallationFee=50;reviewNote='OK'}
$null = Call $retail "/orders/$cCode/final-payment" 'POST' @{amount=112.24;operationId="tl-c2-$([Guid]::NewGuid().ToString('N').Substring(0,14))";method='BankTransfer';reference="C2-$cCode";note='Stage 2'}
$null = Call $billing "/orders/$cCode/final-payment/confirm" 'POST' @{}
$null = Call $retail "/orders/$cCode/cancel" 'POST' @{reason='Customer cancelled pre-install'}
$s2RefPayload = @{amount=50;operationId="tl-s2ref-$([Guid]::NewGuid().ToString('N').Substring(0,12))";method='BankTransfer';reference="S2REF-$cCode";note='Partial refund'}
$s2Ref1 = Call $billing "/orders/$cCode/final-payment/refund" 'POST' $s2RefPayload
$s2RefReplay = Call $billing "/orders/$cCode/final-payment/refund" 'POST' $s2RefPayload
Check ($s2Ref1.additionalChargeRefunded -eq 50 -and $s2RefReplay.additionalChargeRefunded -eq 50) 'TL19 Stage 2 refund on cancelled pre-activation order is idempotent on operationId replay'
