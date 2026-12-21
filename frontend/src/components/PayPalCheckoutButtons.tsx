import { useEffect, useRef, useState, type JSX } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { HStack } from '@astryxdesign/core/HStack';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

interface PayPalButtonsActions {
  resolve: () => Promise<void>;
  reject: () => Promise<void>;
}

interface PayPalButtonsConfig {
  style?: {
    layout?: 'vertical' | 'horizontal';
    color?: 'gold' | 'blue' | 'silver' | 'white' | 'black';
    shape?: 'rect' | 'pill';
    label?: 'paypal' | 'checkout' | 'pay';
    height?: number;
  };
  onClick?: (data: unknown, actions: PayPalButtonsActions) => Promise<void> | void;
  createOrder: () => Promise<string>;
  onApprove: (data: { orderID: string }) => Promise<void>;
  onCancel?: (data: { orderID?: string }) => Promise<void> | void;
  onError?: (err: unknown) => void;
}

interface PayPalButtonsInstance {
  render: (container: HTMLElement) => Promise<void>;
  close?: () => Promise<void>;
}

interface PayPalNamespace {
  Buttons: (config: PayPalButtonsConfig) => PayPalButtonsInstance;
}

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}

let loadedSdkKey: string | null = null;
let sdkLoadPromise: Promise<PayPalNamespace> | null = null;

function loadPayPalSdk(clientId: string, currency: string): Promise<PayPalNamespace> {
  const key = `${clientId}::${currency}`;
  if (typeof window !== 'undefined' && window.paypal && loadedSdkKey === key) {
    return Promise.resolve(window.paypal);
  }
  if (sdkLoadPromise && loadedSdkKey === key) {
    return sdkLoadPromise;
  }

  loadedSdkKey = key;
  sdkLoadPromise = new Promise<PayPalNamespace>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-nexus-paypal-sdk="true"]');
    if (existing) {
      existing.remove();
    }

    const script = document.createElement('script');
    script.dataset.nexusPaypalSdk = 'true';
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=${encodeURIComponent(currency)}&intent=capture&components=buttons`;
    script.async = true;
    script.onload = () => {
      if (window.paypal) {
        resolve(window.paypal);
      } else {
        sdkLoadPromise = null;
        reject(new Error('PayPal SDK loaded but did not expose window.paypal.'));
      }
    };
    script.onerror = () => {
      sdkLoadPromise = null;
      reject(new Error('Failed to load PayPal Sandbox SDK. Check your internet connection and PayPal Client ID.'));
    };
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

export interface PayPalCheckoutButtonsProps {
  clientId: string;
  currency?: string;
  disabled?: boolean;
  onValidate: () => boolean;
  onCreateOrder: () => Promise<string>;
  onApprove: (payPalOrderId: string) => Promise<void>;
  onCancel?: (payPalOrderId?: string) => Promise<void> | void;
  onError: (message: string) => void;
}

/** Lazily loads PayPal JS SDK and renders Sandbox Smart Payment Buttons inside an Astryx container. */
export function PayPalCheckoutButtons({
  clientId,
  currency = 'USD',
  disabled = false,
  onValidate,
  onCreateOrder,
  onApprove,
  onCancel,
  onError,
}: PayPalCheckoutButtonsProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sdkKey = `${clientId}::${currency}`;
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null);
  const sdkReady = readyKey === sdkKey;
  const sdkError = errorState?.key === sdkKey ? errorState.message : null;

  const callbacksRef = useRef({
    disabled,
    onValidate,
    onCreateOrder,
    onApprove,
    onCancel,
    onError,
  });

  useEffect(() => {
    callbacksRef.current = {
      disabled,
      onValidate,
      onCreateOrder,
      onApprove,
      onCancel,
      onError,
    };
  }, [disabled, onValidate, onCreateOrder, onApprove, onCancel, onError]);

  useEffect(() => {
    let active = true;
    let instance: PayPalButtonsInstance | null = null;

    void loadPayPalSdk(clientId, currency)
      .then(async (paypal) => {
        if (!active || !containerRef.current) return;
        containerRef.current.innerHTML = '';

        instance = paypal.Buttons({
          style: {
            layout: 'vertical',
            color: 'gold',
            shape: 'rect',
            label: 'paypal',
            height: 40,
          },
          onClick: (_data, actions) => {
            if (callbacksRef.current.disabled) {
              return actions.reject();
            }
            return callbacksRef.current.onValidate() ? actions.resolve() : actions.reject();
          },
          createOrder: () => callbacksRef.current.onCreateOrder(),
          onApprove: (data) => callbacksRef.current.onApprove(data.orderID),
          onCancel: (data) => callbacksRef.current.onCancel?.(data?.orderID),
          onError: (err) => {
            const msg =
              err instanceof Error && err.message
                ? err.message
                : 'PayPal checkout encountered an error. Please try again.';
            callbacksRef.current.onError(msg);
          },
        });

        await instance.render(containerRef.current);
        if (active) {
          setErrorState(null);
          setReadyKey(sdkKey);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to load PayPal Sandbox checkout buttons.';
        setErrorState({ key: sdkKey, message: msg });
      });

    return () => {
      active = false;
      if (instance?.close) {
        void instance.close().catch(() => undefined);
      }
    };
  }, [clientId, currency, sdkKey]);

  if (sdkError) {
    return (
      <Banner
        status="error"
        container="card"
        collapsible={false}
        title="PayPal SDK unavailable"
        description={sdkError}
      />
    );
  }

  return (
    <VStack gap={2}>
      {!sdkReady && (
        <HStack gap={2} vAlign="center">
          <Spinner size="sm" />
          <Text type="supporting">Loading PayPal Sandbox checkout...</Text>
        </HStack>
      )}
      <VStack ref={containerRef} width="100%" />
    </VStack>
  );
}
