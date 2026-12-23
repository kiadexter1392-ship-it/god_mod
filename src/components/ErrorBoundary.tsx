import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'خطای غیرمنتظره در برنامه' };
  }

  componentDidCatch(error: Error) {
    console.error('BamShahr ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="fixed inset-0 flex items-center justify-center bg-[#131a23] text-[#f4f0e8] p-6"
        >
          <div className="max-w-md w-full rounded-2xl border border-[#c85346]/60 bg-[#1d2735] p-6 text-center space-y-4">
            <h1 className="text-lg font-bold text-[#ffd6d1]">مشکلی در نمایش بام‌شهر پیش آمد</h1>
            <p className="text-xs text-[#cfd8e3] break-words">{this.state.message.slice(0, 260)}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="cursor-pointer rounded-xl bg-[#e0a84b] px-5 py-2.5 text-sm font-bold text-[#141b24]"
            >
              بارگذاری مجدد
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
