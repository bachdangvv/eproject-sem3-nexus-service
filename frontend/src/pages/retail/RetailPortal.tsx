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
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { RoutePath, useRouter } from '../../router/router';
import { DepositsSection } from '../shared/DepositsSection';
import { RetailBillingSection } from './RetailBillingSection';
import { RetailCustomersSection } from './RetailCustomersSection';
import { RetailLifecycleSection } from './RetailLifecycleSection';
import { RetailOrdersSection } from './RetailOrdersSection';
import { CustomerQueriesSection } from '../shared/CustomerQueriesSection';
import { PlanChangesSection } from '../shared/PlanChangesSection';
import { RETAIL_SECTION_META, type RetailSection } from './retailTypes';

export function RetailPortal({ section }: { section: RetailSection }): JSX.Element {
  const { navigate } = useRouter();

  const [prevSection, setPrevSection] = useState<RetailSection>(section);
  const [billingTab, setBillingTab] = useState<'billing' | 'deposits'>('billing');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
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
      <Card padding={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Token size="sm" color="blue" label="Retail" />
            <Heading level={1}>{meta.title}</Heading>
          </HStack>

          <HStack gap={2} vAlign="center">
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

      {(section === 'orders' || section === 'lifecycle' || section === 'plan-changes') && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Retail orders and connections view"
            value={section}
            onChange={(val) => {
              if (val === 'lifecycle') navigate(RoutePath.RETAIL_LIFECYCLE);
              else if (val === 'plan-changes') navigate(RoutePath.RETAIL_PLAN_CHANGES);
              else navigate(RoutePath.RETAIL_ORDERS);
            }}
          >
            <SegmentedControlItem value="orders" label="Service Orders" />
            <SegmentedControlItem value="lifecycle" label="Connections" />
            <SegmentedControlItem value="plan-changes" label="Plan Changes" />
          </SegmentedControl>
        </HStack>
      )}

      {section === 'billing' ? (
        <>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <SegmentedControl
              label="Retail billing workspace view"
              value={billingTab}
              onChange={(val) => setBillingTab(val as 'billing' | 'deposits')}
            >
              <SegmentedControlItem value="billing" label="In-Store Billing" />
              <SegmentedControlItem value="deposits" label="Security Deposits" />
            </SegmentedControl>
          </HStack>
          {billingTab === 'billing' && renderSection()}
          {billingTab === 'deposits' && (
            <DepositsSection role="Retail" refreshTrigger={refreshTrigger} onChanged={handleRefresh} />
          )}
        </>
      ) : (
        renderSection()
      )}
    </VStack>
  );
}
