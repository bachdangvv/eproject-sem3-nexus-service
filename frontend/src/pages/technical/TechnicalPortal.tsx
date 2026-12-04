/**
 * Technical operations portal shell routing across feasibility assessments, connection
 * activations/lifecycle/plan-change reviews, order pipeline, and hardware stock.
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
import { PlanChangesSection } from '../shared/PlanChangesSection';
import { TechnicalAssessmentsSection } from './TechnicalAssessmentsSection';
import { TechnicalConnectionsSection } from './TechnicalConnectionsSection';
import { TechnicalEquipmentSection } from './TechnicalEquipmentSection';
import { TechnicalLifecycleSection } from './TechnicalLifecycleSection';
import { TechnicalOrdersSection } from './TechnicalOrdersSection';
import { TECHNICAL_SECTION_META, type TechnicalSection } from './technicalTypes';

export function TechnicalPortal({ section }: { section: TechnicalSection }): JSX.Element {
  const { navigate } = useRouter();

  const [prevSection, setPrevSection] = useState<TechnicalSection>(section);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [itemCount, setItemCount] = useState<number | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const activeSectionRef = useRef<TechnicalSection>(section);
  const isMountedRef = useRef(true);

  if (prevSection !== section) {
    setPrevSection(section);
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

  const meta = TECHNICAL_SECTION_META[section];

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
      case 'assessments':
        return <TechnicalAssessmentsSection key="assessments" {...sharedProps} />;
      case 'connections':
        return <TechnicalConnectionsSection key="connections" {...sharedProps} />;
      case 'equipment':
        return <TechnicalEquipmentSection key="equipment" {...sharedProps} />;
      case 'lifecycle':
        return <TechnicalLifecycleSection key="lifecycle" {...sharedProps} />;
      case 'plan-changes':
        return <PlanChangesSection key="plan-changes" roleMode="technical" {...sharedProps} />;
      case 'orders':
        return <TechnicalOrdersSection key="orders" {...sharedProps} />;
    }
  };

  return (
    <VStack gap={6}>
      <Card padding={4}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Token size="sm" color="blue" label="Technical" />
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

      {(section === 'assessments' || section === 'orders') && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Technical orders and feasibility view"
            value={section}
            onChange={(val) =>
              navigate(val === 'orders' ? RoutePath.TECHNICAL_ORDERS : RoutePath.TECHNICAL_ASSESSMENTS)
            }
          >
            <SegmentedControlItem value="assessments" label="Step 4 · Field Surveys" />
            <SegmentedControlItem value="orders" label="All Orders & Search" />
          </SegmentedControl>
        </HStack>
      )}

      {(section === 'connections' || section === 'lifecycle' || section === 'plan-changes') && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Technical connection management view"
            value={section}
            onChange={(val) => {
              if (val === 'lifecycle') navigate(RoutePath.TECHNICAL_LIFECYCLE);
              else if (val === 'plan-changes') navigate(RoutePath.TECHNICAL_PLAN_CHANGES);
              else navigate(RoutePath.TECHNICAL_CONNECTIONS);
            }}
          >
            <SegmentedControlItem value="connections" label="Step 7 · Installations" />
            <SegmentedControlItem value="lifecycle" label="Active Lifecycle" />
            <SegmentedControlItem value="plan-changes" label="Plan Change Reviews" />
          </SegmentedControl>
        </HStack>
      )}

      {renderSection()}
    </VStack>
  );
}
