"use client";

import { FileText } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

export function WorkbenchLayout({
  editor,
  consolePanel,
  problem,
  collapsed,
}: {
  editor: ReactNode;
  consolePanel: ReactNode;
  problem: ReactNode;
  collapsed: boolean;
}) {
  const layout = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const element = layout.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < 640);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={layout} className="cw-layout" data-compact={compact} data-question-hidden={collapsed}>
      <Group className="cw-panes" orientation={compact ? "vertical" : "horizontal"}>
        {!collapsed && (
          <Panel defaultSize="33%" minSize={compact ? "8rem" : "12rem"}>
            <section className="cw-pane cw-problem" aria-label="Question">
              <header className="cw-pane-heading">
                <FileText size={16} aria-hidden />
                Question
              </header>
              <div className="cw-problem-content">{problem}</div>
            </section>
          </Panel>
        )}
        {!collapsed && (
          <Separator
            className="cw-separator"
            aria-label="Resize question panel"
          />
        )}
        <Panel
          defaultSize={collapsed ? "100%" : "67%"}
          minSize={compact ? "21rem" : "22rem"}
        >
          <Group orientation="vertical">
            <Panel defaultSize="64%" minSize="9rem">
              {editor}
            </Panel>
            <Separator className="cw-separator" aria-label="Resize code and console" />
            <Panel minSize="8rem">
              <section className="cw-pane cw-console-panel" aria-label="Console">
                {consolePanel}
              </section>
            </Panel>
          </Group>
        </Panel>
      </Group>
    </div>
  );
}
