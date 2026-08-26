// Use a simpler approach with a comment to explain the type
declare global {
    interface Window {
        analite: {
             
            q?: any[]; // Command queue for legacy API
            init: (opts: any) => void;
            trackPageview: (opts?: any) => Promise<void> | void;
             
            trackEvent: (eventName: string, opts?: any) => void;
            cleanup: () => void;
        };
    }
}

export {};
