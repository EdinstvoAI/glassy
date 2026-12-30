export type CSSProperties = Record<string, string | number | undefined>;
export type ReactNode = unknown;
export type Ref<T> = ((instance: T | null) => void) | { current: T | null } | null;
export type ForwardRefExoticComponent<P> = ((props: P) => ReactNode) & { displayName?: string };
export function createElement(type: string, props: Record<string, unknown> | null, ...children: ReactNode[]): ReactNode;
export function forwardRef<T, P = Record<string, unknown>>(
  render: (props: P, ref: Ref<T>) => ReactNode,
): ForwardRefExoticComponent<P & { ref?: Ref<T> }>;
export function useRef<T>(initialValue: T): { current: T };
export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
export function useImperativeHandle<T>(ref: Ref<T> | undefined, createHandle: () => T, deps?: readonly unknown[]): void;
