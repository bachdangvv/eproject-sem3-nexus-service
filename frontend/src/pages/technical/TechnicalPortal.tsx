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
import { TechnicalEquipmentSection } from './TechnicalEquipmentSection';
import { TechnicalLifecycleSection } from './TechnicalLifecycleSection';
import { TechnicalWorkQueueSection } from './TechnicalWorkQueueSection';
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
        return (
          <TechnicalWorkQueueSection
            key="work-queue"
            initialFilter="ALL"
            {...sharedProps}
          />
        );
      case 'connections':
        return (
          <TechnicalWorkQueueSection
            key="work-queue"
            initialFilter="installation"
            onStageFilterChange={(next) => {
              if (next !== 'installation') {
                navigate(RoutePath.TECHNICAL_ASSESSMENTS);
              }
            }}
            {...sharedProps}
          />
        );
      case 'equipment':
        return <TechnicalEquipmentSection key="equipment" {...sharedProps} />;
      case 'lifecycle':
        return <TechnicalLifecycleSection key="lifecycle" roleMode="technical" hidePricing {...sharedProps} />;
      case 'plan-changes':
        return <PlanChangesSection key="plan-changes" roleMode="technical" hidePricing {...sharedProps} />;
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

      {section !== 'equipment' && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Technical field operations view"
            value={section === 'connections' ? 'assessments' : section}
            onChange={(val) => {
              if (val === 'lifecycle') navigate(RoutePath.TECHNICAL_LIFECYCLE);
              else if (val === 'plan-changes') navigate(RoutePath.TECHNICAL_PLAN_CHANGES);
              else navigate(RoutePath.TECHNICAL_ASSESSMENTS);
            }}
          >
            <SegmentedControlItem value="assessments" label="Work Queue" />
            <SegmentedControlItem value="lifecycle" label="Connections" />
            <SegmentedControlItem value="plan-changes" label="Plan Changes" />
          </SegmentedControl>
        </HStack>
      )}

      {renderSection()}
    </VStack>
  );
}
