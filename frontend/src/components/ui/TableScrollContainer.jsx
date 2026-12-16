import React, { useRef, useEffect } from 'react';

/**
 * TableScrollContainer
 * Wraps tables with full-width screen stretch layout and synced top + bottom horizontal scrollbars.
 */
const TableScrollContainer = ({ children, className = "" }) => {
  const topScrollRef = useRef(null);
  const bottomScrollRef = useRef(null);
  const tableWrapperRef = useRef(null);
  const dummyContentRef = useRef(null);
  const syncSourceRef = useRef(null);
  const rafRef = useRef(null);

  // Sync scrollbar widths and positions
  useEffect(() => {
    const updateWidth = () => {
      if (tableWrapperRef.current && dummyContentRef.current) {
        const scrollWidth = bottomScrollRef.current
          ? bottomScrollRef.current.scrollWidth
          : tableWrapperRef.current.scrollWidth;
        dummyContentRef.current.style.width = `${scrollWidth}px`;
      }
    };

    updateWidth();

    const resizeObserver = new ResizeObserver(() => updateWidth());
    if (bottomScrollRef.current) {
      resizeObserver.observe(bottomScrollRef.current);
    }
    if (tableWrapperRef.current) {
      resizeObserver.observe(tableWrapperRef.current);
    }

    return () => {
      resizeObserver.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [children]);

  const scheduleClearSyncSource = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = requestAnimationFrame(() => {
      syncSourceRef.current = null;
      rafRef.current = null;
    });
  };

  const handleTopScroll = () => {
    if (syncSourceRef.current === 'bottom') return;
    if (topScrollRef.current && bottomScrollRef.current) {
      syncSourceRef.current = 'top';
      bottomScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
      scheduleClearSyncSource();
    }
  };

  const handleBottomScroll = () => {
    if (syncSourceRef.current === 'top') return;
    if (topScrollRef.current && bottomScrollRef.current) {
      syncSourceRef.current = 'bottom';
      topScrollRef.current.scrollLeft = bottomScrollRef.current.scrollLeft;
      scheduleClearSyncSource();
    }
  };

  return (
    <div className={`w-full max-w-full min-w-0 space-y-1 ${className}`}>
      {/* Top Horizontal Scrollbar - desktop convenience bar */}
      <div
        ref={topScrollRef}
        onScroll={handleTopScroll}
        className="hidden sm:block w-full overflow-x-auto overflow-y-hidden bg-transparent border-0 mb-1"
        style={{ height: '10px' }}
      >
        <div ref={dummyContentRef} style={{ height: '1px' }} />
      </div>

      {/* Main Table Scroll Container */}
      <div
        ref={bottomScrollRef}
        onScroll={handleBottomScroll}
        className="w-full max-w-full overflow-x-auto overscroll-x-contain border border-slate-200/80 dark:border-slate-700/80 rounded-2xl shadow-xs bg-white dark:bg-slate-800"
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        <div ref={tableWrapperRef} className="w-full min-w-max">
          {children}
        </div>
      </div>
    </div>
  );
};

export default TableScrollContainer;
