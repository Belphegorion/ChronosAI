import React, { useState } from 'react';
import { DynamicHODRule } from '../types/timetable';
import { Bot, ToggleLeft, ToggleRight, Sparkles, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface HODRuleAssistantProps {
  rules: DynamicHODRule[];
  onToggleRule: (ruleId: string) => void;
  onAddRulePrompt: (promptText: string) => void | Promise<void>;
  onReSolve?: () => void;
  isSolving?: boolean;
  error?: string | null;
  quickPrompts?: string[];
}

const DEFAULT_QUICK_PROMPTS = [
  'Contiguous 2-Hr AI Lab on Thursday',
  'Dr. Vikram Kapoor Friday Research Day Off',
  'Morning 09:00 Core CS Session Only',
];

export const HODRuleAssistant: React.FC<HODRuleAssistantProps> = ({
  rules,
  onToggleRule,
  onAddRulePrompt,
  onReSolve,
  isSolving = false,
  error,
  quickPrompts,
}) => {
  const [promptInput, setPromptInput] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const activeQuickPrompts = quickPrompts && quickPrompts.length > 0 ? quickPrompts : DEFAULT_QUICK_PROMPTS;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim() || isSolving) return;

    const text = promptInput.trim();
    setPromptInput('');
    setFeedback(`Processing and re-solving: "${text}"...`);

    try {
      await onAddRulePrompt(text);
      setFeedback(`Constraint resolved and applied: "${text}". Verified with CP-SAT solver!`);
    } catch (err: any) {
      setFeedback(null);
    }

    setTimeout(() => setFeedback(null), 6000);
  };

  const handleApplyQuickPrompt = (prompt: string) => {
    setPromptInput(prompt);
  };

  return (
    <section aria-label="Administrative Rule Assistant" className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3">
      <div className="rounded-xl border border-hairline bg-surface p-3.5 sm:p-5 shadow-xs">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-hairline pb-3 mb-4 gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-elevated border border-hairline text-primary shrink-0 shadow-xs">
              <Bot className="h-4 w-4 text-secondary" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-primary flex flex-wrap items-center gap-1.5">
                <span>Dynamic HOD Constraints</span>
                <span className="rounded bg-elevated border border-hairline px-1.5 py-0.5 font-mono text-[9px] font-semibold text-muted uppercase">
                  Optimization Rules
                </span>
              </h3>
              <p className="text-xs text-muted">
                Inject contiguous 2-hr practical labs, educator day off requests, or room constraints conversationally.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3 font-mono text-xs text-muted">
            <span>
              Active Rules: <span className="text-primary font-bold">{rules.filter((r) => r.active).length}</span> / {rules.length}
            </span>
            {onReSolve && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onReSolve}
                disabled={isSolving}
                loading={isSolving}
                aria-label="Resolve constraints: Re-solve timetable with active HOD rules"
                className="min-h-[44px] sm:min-h-[36px] px-3 text-xs font-semibold flex items-center space-x-1 border-hairline bg-elevated hover:bg-surface text-primary"
              >
                <RefreshCw className={`h-3 w-3 ${isSolving ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{isSolving ? 'Resolving...' : 'Resolve'}</span>
              </Button>
            )}
          </div>
        </div>

        {/* Conversational NLP Input Bar */}
        <form onSubmit={handleSubmit} className="mb-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                <Sparkles className="h-4 w-4 text-muted" aria-hidden="true" />
              </div>
              <input
                id="hod-rule-prompt"
                name="hod-rule-prompt"
                aria-label="Dynamic HOD scheduling rule prompt"
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="e.g., 'Schedule 2-hr Lab block on Thursday and protect faculty morning slots'..."
                className="w-full min-w-0 rounded-lg border border-hairline bg-elevated py-3 pl-10 pr-3 text-xs sm:text-sm text-primary placeholder-muted focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 focus:outline-none font-sans"
              />
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={isSolving || !promptInput.trim()}
              loading={isSolving}
              aria-label="Add constraint: Inject rule into CP-SAT solver and re-solve schedule"
              className="w-full sm:w-auto shrink-0 min-h-[44px] sm:min-h-[42px] px-4 bg-primary text-primary-foreground font-bold hover:bg-primary/90 flex items-center justify-center space-x-1.5"
            >
              <span>{isSolving ? 'Adding...' : 'Add Rule'}</span>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>

          {/* Quick-Prompt Chips */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] text-muted uppercase mr-1">Quick Prompts:</span>
            {activeQuickPrompts.map((qp) => (
              <Button
                key={qp}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleApplyQuickPrompt(qp)}
                className="min-h-[44px] sm:min-h-[30px] rounded border border-hairline bg-elevated px-2.5 py-1.5 text-xs sm:text-[11px] text-secondary hover:border-strong hover:text-primary transition-colors inline-flex items-center whitespace-normal text-left h-auto"
              >
                + {qp}
              </Button>
            ))}
          </div>

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className="mt-2.5 flex items-center space-x-2 text-xs text-primary bg-elevated border border-hairline p-2.5 rounded-md"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
              <span className="font-semibold">{feedback}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-2.5 flex items-center space-x-2 text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/30 p-2.5 rounded-md font-semibold"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </form>

        {/* Active Rules Grid */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {rules.map((rule) => (
            <div
              key={rule.id}
              role="switch"
              tabIndex={0}
              aria-checked={rule.active}
              aria-label={`${rule.title} - ${rule.active ? 'Active' : 'Inactive'}`}
              onClick={() => onToggleRule(rule.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleRule(rule.id);
                }
              }}
              className={`tactile-button flex cursor-pointer flex-col justify-between rounded-lg border p-3.5 shadow-xs ${
                rule.active
                  ? 'border-strong bg-elevated'
                  : 'border-hairline bg-surface opacity-60 hover:opacity-90'
              }`}
            >
              <div className="flex items-start justify-between">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-muted">
                  {rule.ruleType.replace('_', ' ')}
                </span>
                {rule.active ? (
                  <ToggleRight className="h-5 w-5 text-primary" aria-hidden="true" />
                ) : (
                  <ToggleLeft className="h-5 w-5 text-muted" aria-hidden="true" />
                )}
              </div>

              <div className="mt-1.5 text-xs font-semibold text-primary break-words leading-snug">{rule.title}</div>
              <p className="mt-1 text-[11px] text-muted break-words leading-relaxed">{rule.description}</p>

              <div className="mt-2.5 flex items-center justify-between pt-2 border-t border-hairline text-[10px] font-mono">
                <span className="text-secondary font-bold">{rule.courseCode}</span>
                <span className={rule.isHard ? 'text-red-500 dark:text-red-400 font-bold' : 'text-muted'}>
                  {rule.isHard ? 'HARD INVARIANT' : 'SOFT PENALTY'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
