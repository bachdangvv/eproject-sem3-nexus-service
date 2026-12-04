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
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { RoutePath, useRouter } from '../../router/router';
import { PlanChangesSection } from '../shared/PlanChangesSection';
import { TechnicalAssessmentsSection } from './TechnicalAssessmentsSection';
import { TechnicalConnectionsSection } from './TechnicalConnectionsSection';
import { TechnicalEquipmentSection } from './TechnicalEquipmentSection';
import { TechnicalLifecycleSection } from './TechnicalLifecycleSection';
import { TechnicalOrdersSection } from './TechnicalOrdersSection';
import { TechnicalWorkflowSection } from './TechnicalWorkflowSection';
import { TECHNICAL_SECTION_META, type TechnicalSection } from './technicalTypes';

export function TechnicalPortal({ section }: { section: TechnicalSection }): JSX.Element {
  const { navigate } = useRouter();

  const [prevSection, setPrevSection] = useState<TechnicalSection>(section);
  const [surveyMode, setSurveyMode] = useState<'workflow' | 'legacy'>('workflow');
  const [installMode, setInstallMode] = useState<'workflow' | 'legacy'>('workflow');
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
        return surveyMode === 'workflow' ? (
          <TechnicalWorkflowSection key="workflow-surveys" mode="surveys" {...sharedProps} />
        ) : (
          <TechnicalAssessmentsSection key="assessments" {...sharedProps} />
        );
      case 'connections':
        return installMode === 'workflow' ? (
          <TechnicalWorkflowSection key="workflow-installations" mode="installations" {...sharedProps} />
        ) : (
          <TechnicalConnectionsSection key="connections" {...sharedProps} />
        );
      case 'equipment':
        return <TechnicalEquipmentSection key="equipment" {...sharedProps} />;
      case 'lifecycle':
        return <TechnicalLifecycleSection key="lifecycle" {...sharedProps} />;
      case 'plan-changes':
        return <PlanChangesSection key="plan-changes" roleMode="technical" {...sharedProps} />;
      case 'orders':
        return <TechnicalOrdersSection key="orders" {...sharedProps} />;
      case 'reports':
        return <TechnicalWorkflowSection key="workflow-reports" mode="reports" {...sharedProps} />;
    }
  };

  return (
    <VStack gap={6}>
      <Card padding={5}>
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={4}>
          <VStack gap={1}>
            <HStack gap={2} vAlign="center">
              <Token size="sm" color="blue" label="Technical" />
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

      {(section === 'assessments' || section === 'orders') && (
        <HStack hAlign="between" vAlign="center" wrap="wrap" gap={3}>
          <SegmentedControl
            label="Technical orders and feasibility view"
            value={section}
            onChange={(val) =>
              navigate(val === 'orders' ? RoutePath.TECHNICAL_ORDERS : RoutePath.TECHNICAL_ASSESSMENTS)
            }
          >
            <SegmentedControlItem value="assessments" label="Site Surveys" />
            <SegmentedControlItem value="orders" label="All Orders & Search" />
          </SegmentedControl>
          {section === 'assessments' && (
            <SegmentedControl
              label="Survey mode"
              value={surveyMode}
              onChange={(val) => setSurveyMode(val as 'workflow' | 'legacy')}
            >
              <SegmentedControlItem value="workflow" label="Photo Evidence + Cable Survey" />
              <SegmentedControlItem value="legacy" label="Quick Legacy Assess" />
            </SegmentedControl>
          )}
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
            <SegmentedControlItem value="connections" label="Installations & Activation" />
            <SegmentedControlItem value="lifecycle" label="Active Lifecycle" />
            <SegmentedControlItem value="plan-changes" label="Plan Change Reviews" />
          </SegmentedControl>
          {section === 'connections' && (
            <SegmentedControl
              label="Installation mode"
              value={installMode}
              onChange={(val) => setInstallMode(val as 'workflow' | 'legacy')}
            >
              <SegmentedControlItem value="workflow" label="Physical Install & Handover" />
              <SegmentedControlItem value="legacy" label="Direct Legacy Activate" />
            </SegmentedControl>
          )}
        </HStack>
      )}

      {renderSection()}
    </VStack>
  );
}
