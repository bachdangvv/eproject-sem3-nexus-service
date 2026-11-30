/**
 * Retail storefront portal shell routing across customer onboarding, service requests,
 * orders, connection lifecycle/plan changes, in-store billing, and queries/FAQ.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { RoutePath, useRouter } from '../../router/router';
import { StatusLabel } from '../../components/StatusViews';
import { apiRequest } from '../../services/apiClient';
import type { DepositView } from '../../types/nexus';
import { DepositsSection, needsDepositAction } from '../shared/DepositsSection';
import { AdvancesSection } from '../shared/AdvancesSection';
import { RetailBillingSection } from './RetailBillingSection';
import { RetailCustomersSection } from './RetailCustomersSection';
import { RetailLifecycleSection } from './RetailLifecycleSection';
import { RetailOrdersSection } from './RetailOrdersSection';
import { RetailRequestsSection } from './RetailRequestsSection';
import { CustomerQueriesSection } from '../shared/CustomerQueriesSection';
import { PlanChangesSection } from '../shared/PlanChangesSection';
import { RETAIL_SECTION_META, type RetailSection } from './retailTypes';

export function RetailPortal({ section }: { section: RetailSection }): JSX.Element {
  const { navigate } = useRouter();

  const [prevSection, setPrevSection] = useState<RetailSection>(section);
  const [billingTab, setBillingTab] = useState<'billing' | 'deposits' | 'advances'>('billing');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [depositRecords, setDepositRecords] = useState<DepositView[]>([]);
  const [itemCount, setItemCount] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const activeSectionRef = useRef<RetailSection>(section);
  const isMountedRef = useRef(true);

  if (prevSection !== section) {
    setPrevSection(section);
    setBillingTab('billing');
    setItemCount(null);
    setIsRefreshing(false);
  }

  useLayoutEffect(() => {
    activeSectionRef.current = section;
  }, [section]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (section !== 'billing') return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => apiRequest<DepositView[]>('/deposits'))
      .then((data) => {
        if (!cancelled && isMountedRef.current) {
          setDepositRecords(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [section, refreshTrigger]);

  const pendingDeposits = useMemo(
    () => depositRecords.filter((r) => needsDepositAction(r, 'Retail')),
    [depositRecords],
  );

  const meta = RETAIL_SECTION_META[section];

  const handleRefresh = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const sectionCallbacks = useMemo(
    () => ({
      onCountChange: (count: number | null) => {
        if (isMountedRef.current && activeSectionRef.current === section) {
          setItemCount(count);
        }
      },
      onRefreshingChange: (refreshing: boolean) => {
        if (isMountedRef.current && activeSectionRef.current === section) {
          setIsRefreshing(refreshing);
        }
      },
    }),
    [section],
  );

  const renderSection = () => {
    const sharedProps = {
      refreshTrigger,
      onCountChange: sectionCallbacks.onCountChange,
      onRefreshingChange: sectionCallbacks.onRefreshingChange,
    };

    switch (section) {
      case 'customers':
        return <RetailCustomersSection key="customers" initialView="directory" {...sharedProps} />;
      case 'requests':
        return <RetailRequestsSection key="requests" {...sharedProps} />;
      case 'orders':
        return <RetailOrdersSection key="orders" {...sharedProps} />;
      case 'billing':
        return <RetailBillingSection key="billing" {...sharedProps} />;
      case 'lifecycle':
        return <RetailLifecycleSection key="lifecycle" {...sharedProps} />;
      case 'documents':
        return <RetailCustomersSection key="customers-docs" initialView="documents" {...sharedProps} />;
      case 'plan-changes':
        return <PlanChangesSection key="plan-changes" roleMode="retail" {...sharedProps} />;
      case 'queries':
        return <CustomerQueriesSection key="queries" portalRole="Retail" {...sharedProps} />;
    }
  };

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={4}>
          <VStack gap={1}>
            <HStack gap={2} vAlign="center">
              <Token size="sm" color="blue" label="Retail" />
              <Token size="sm" color="teal" label={meta.tokenLabel} />
            </HStack>
            <Heading level={1}>{meta.title}</Heading>
            <Text type="supporting">{meta.subtitle}</Text>
          </VStack>

          <HStack gap={3} vAlign="center">
            <Badge
              variant="neutral"
              label={itemCount !== null ? `${itemCount} ${meta.countLabel}` : '...'}
            />
            <Button
              size="sm"
              variant="secondary"
              label="Refresh"
              isLoading={isRefreshing}
              isDisabled={isRefreshing}
              onClick={handleRefresh}
            />
          </HStack>
        </HStack>
      </Card>

      {(section === 'lifecycle' || section === 'plan-changes') && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Retail connection management view"
            value={section}
            onChange={(val) =>
              navigate(
                val === 'plan-changes'
                  ? RoutePath.RETAIL_PLAN_CHANGES
                  : RoutePath.RETAIL_LIFECYCLE,
              )
            }
          >
            <SegmentedControlItem value="lifecycle" label="Connection Lifecycle" />
            <SegmentedControlItem value="plan-changes" label="Plan Change Requests" />
          </SegmentedControl>
        </HStack>
      )}

      {section === 'billing' ? (
        <>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <SegmentedControl
              label="Retail billing workspace view"
              value={billingTab}
              onChange={(val) => setBillingTab(val as 'billing' | 'deposits' | 'advances')}
            >
              <SegmentedControlItem value="billing" label="In-Store Billing" />
              <SegmentedControlItem
                value="deposits"
                label={pendingDeposits.length > 0 ? `Security Deposits (${pendingDeposits.length})` : 'Security Deposits'}
              />
              <SegmentedControlItem value="advances" label="Advance Payments" />
            </SegmentedControl>
          </HStack>
          {billingTab === 'billing' && pendingDeposits.length > 0 && (
            <Card variant="muted" padding={4}>
              <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
                <StatusLabel
                  variant="warning"
                  label={`${pendingDeposits.length} ${pendingDeposits.length === 1 ? 'order' : 'orders'} awaiting deposit collection`}
                />
                <Button
                  size="sm"
                  variant="primary"
                  label="Collect deposits"
                  onClick={() => setBillingTab('deposits')}
                />
              </HStack>
            </Card>
          )}
          {billingTab === 'billing' && renderSection()}
          {billingTab === 'deposits' && (
            <DepositsSection role="Retail" refreshTrigger={refreshTrigger} onChanged={handleRefresh} />
          )}
          {billingTab === 'advances' && (
            <AdvancesSection role="Retail" refreshTrigger={refreshTrigger} onChanged={handleRefresh} />
          )}
        </>
      ) : (
        renderSection()
      )}
    </VStack>
  );
}
