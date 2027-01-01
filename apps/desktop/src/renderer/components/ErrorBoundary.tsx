import React from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[mydas] Renderer error:', error, info.componentStack);
    void window.mydasWindow?.reportCrash({
      source: 'renderer:ErrorBoundary',
      message: error.message || String(error),
      stack: [error.stack, info.componentStack].filter(Boolean).join('\n'),
    });
  }

  render(): React.ReactNode {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
          <Card className="w-full max-w-md space-y-4 border-border p-6">
            <div className="space-y-1">
              <h1 className="text-lg font-semibold tracking-tight">Something went wrong</h1>
              <p className="text-xs text-muted-foreground">
                The interface encountered an unexpected error. Your ledger file on disk is safe, and
                details were saved to <code className="font-mono">logs/crash.log</code>.
              </p>
            </div>
            <div className="rounded-md border border-destructive/30 bg-outflow-subtle px-3 py-2 font-mono text-xs text-destructive break-words">
              {this.state.error.message || 'Unknown rendering error'}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  void window.mydasWindow?.openCrashLogs();
                }}
              >
                Open Logs
              </Button>
              <Button onClick={() => window.location.reload()}>Reload App</Button>
            </div>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
