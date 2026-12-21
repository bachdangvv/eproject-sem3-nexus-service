/**
 * Admin operations portal shell routing across service plans, products, cities/outlets,
 * employees, customers/documents, vendors/procurement, and customer queries.
 */
import { useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { RoutePath, useRouter } from '../../router/router';
import { ADMIN_SECTION_META, type AdminSection } from './adminTypes';
import { CitiesSection } from './CitiesSection';
import { CustomersSection } from './CustomersSection';
import { EmployeesSection } from './EmployeesSection';
import { PlansSection } from './PlansSection';
import { ProductsSection } from './ProductsSection';
import { PurchasesSection } from './PurchasesSection';
import { RetailShopsSection } from './RetailShopsSection';
import { VendorsSection } from './VendorsSection';
import { CustomerQueriesSection } from '../shared/CustomerQueriesSection';
import { DocumentsSection } from '../shared/DocumentsSection';
import { LifecycleRequestsPanel } from '../shared/LifecycleRequestsPanel';
import { PlanChangesSection } from '../shared/PlanChangesSection';

export function AdminPortal({ section }: { section: AdminSection }): JSX.Element {
  const { navigate } = useRouter();
  const [prevSection, setPrevSection] = useState<AdminSection>(section);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [itemCount, setItemCount] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const activeSectionRef = useRef<AdminSection>(section);

  if (prevSection !== section) {
    setPrevSection(section);
    setItemCount(null);
    setIsRefreshing(false);
  }

  useLayoutEffect(() => {
    activeSectionRef.current = section;
  }, [section]);

  const meta = ADMIN_SECTION_META[section];

  const handleRefresh = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const sectionCallbacks = useMemo(
    () => ({
      onCountChange: (count: number | null) => {
        if (activeSectionRef.current === section) {
          setItemCount(count);
        }
      },
      onRefreshingChange: (refreshing: boolean) => {
        if (activeSectionRef.current === section) {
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
      case 'plans':
        return <PlansSection key="plans" {...sharedProps} />;
      case 'products':
        return <ProductsSection key="products" {...sharedProps} />;
      case 'cities':
        return <CitiesSection key="cities" {...sharedProps} />;
      case 'employees':
        return <EmployeesSection key="employees" {...sharedProps} />;
      case 'customers':
        return <CustomersSection key="customers" {...sharedProps} />;
      case 'retail-shops':
        return <RetailShopsSection key="retail-shops" {...sharedProps} />;
      case 'vendors':
        return <VendorsSection key="vendors" {...sharedProps} />;
      case 'purchases':
        return <PurchasesSection key="purchases" {...sharedProps} />;
      case 'documents':
        return <DocumentsSection key="documents" portalRole="Admin" {...sharedProps} />;
      case 'plan-changes':
        return <PlanChangesSection key="plan-changes" roleMode="admin" {...sharedProps} />;
      case 'lifecycle-requests':
        return <LifecycleRequestsPanel key="lifecycle-requests" roleMode="admin" {...sharedProps} />;
      case 'queries':
        return <CustomerQueriesSection key="queries" portalRole="Admin" {...sharedProps} />;
    }
  };

  const renderSubTabs = () => {
    if (section === 'plans' || section === 'plan-changes' || section === 'lifecycle-requests') {
      return (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Service plans workspace view"
            value={section}
            onChange={(val) => {
              if (val === 'plan-changes') navigate(RoutePath.ADMIN_PLAN_CHANGES);
              else if (val === 'lifecycle-requests') navigate(RoutePath.ADMIN_LIFECYCLE_REQUESTS);
              else navigate(RoutePath.ADMIN_PLANS);
            }}
          >
            <SegmentedControlItem value="plans" label="Plans Catalog" />
            <SegmentedControlItem value="plan-changes" label="Plan Change Requests" />
            <SegmentedControlItem value="lifecycle-requests" label="Lifecycle Requests" />
          </SegmentedControl>
        </HStack>
      );
    }

    if (section === 'cities' || section === 'retail-shops') {
      return (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Cities and retail outlets workspace view"
            value={section}
            onChange={(val) =>
              navigate(val === 'retail-shops' ? RoutePath.ADMIN_RETAIL_SHOPS : RoutePath.ADMIN_CITIES)
            }
          >
            <SegmentedControlItem value="cities" label="Territory Cities" />
            <SegmentedControlItem value="retail-shops" label="Retail Outlets" />
          </SegmentedControl>
        </HStack>
      );
    }

    if (section === 'products' || section === 'vendors' || section === 'purchases') {
      return (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Equipment and procurement workspace view"
            value={section}
            onChange={(val) => {
              if (val === 'vendors') navigate(RoutePath.ADMIN_VENDORS);
              else if (val === 'purchases') navigate(RoutePath.ADMIN_PURCHASES);
              else navigate(RoutePath.ADMIN_PRODUCTS);
            }}
          >
            <SegmentedControlItem value="products" label="Products" />
            <SegmentedControlItem value="vendors" label="Vendors" />
            <SegmentedControlItem value="purchases" label="Purchase Orders" />
          </SegmentedControl>
        </HStack>
      );
    }

    if (section === 'employees' || section === 'customers' || section === 'documents') {
      return (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Users and accounts workspace view"
            value={section}
            onChange={(val) => {
              if (val === 'customers') navigate(RoutePath.ADMIN_CUSTOMERS);
              else if (val === 'documents') navigate(RoutePath.ADMIN_DOCUMENTS);
              else navigate(RoutePath.ADMIN_EMPLOYEES);
            }}
          >
            <SegmentedControlItem value="employees" label="Staff Accounts" />
            <SegmentedControlItem value="customers" label="Customers" />
            <SegmentedControlItem value="documents" label="Documents" />
          </SegmentedControl>
        </HStack>
      );
    }

    return null;
  };

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Token size="sm" color="purple" label="Admin" />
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

      {renderSubTabs()}
      {renderSection()}
    </VStack>
  );
}
