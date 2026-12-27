import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  FileText,
  Info,
  ListChecks,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { HoverTooltip } from "@/components/ui/tooltip";
import {
  compareFixture,
  listFixtureFiles,
  listFixtureProfiles,
  type FixtureCompareResult,
  type FixtureFileSummary,
  type FixtureProfile,
} from "@/lib/fixturesApi";
import { diffJson } from "@/lib/jsonDiff";
import { readStoredNumber, writeStoredValue } from "@/lib/storage";
import { cn } from "@/lib/utils";

interface JsonDiffFixtureBarProps {
  onCompared: (result: FixtureCompareResult) => void;
}

type BatchRow =
  | {
      key: string;
      fileName: string;
      requestId: string;
      status: "match";
      result: FixtureCompareResult;
    }
  | {
      key: string;
      fileName: string;
      requestId: string;
      status: "diff";
      diffCount: number;
      result: FixtureCompareResult;
    }
  | {
      key: string;
      fileName: string;
      requestId: string;
      status: "error";
      message: string;
    };

function parseBatchPairs(
  raw: string
): Array<{ testcase: string; requestId: string }> {
  const pairs: Array<{ testcase: string; requestId: string }> = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/[\t,]+|\s{2,}|\s+/).filter(Boolean);
    const testcase = parts[0];
    const requestId = parts[1];
    if (testcase && requestId) {
      pairs.push({ testcase, requestId });
    }
  }
  return pairs;
}

function countDiffs(expectedText: string, actualText: string): number {
  try {
    const expected: unknown = JSON.parse(expectedText);
    const actual: unknown = JSON.parse(actualText);
    return diffJson(expected, actual).length;
  } catch {
    return expectedText === actualText ? 0 : 1;
  }
}

export function JsonDiffFixtureBar({ onCompared }: JsonDiffFixtureBarProps) {
  const [profiles, setProfiles] = useState<FixtureProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<number | null>(
    () => readStoredNumber("utility.fixtures.profileId")
  );
  const [files, setFiles] = useState<FixtureFileSummary[]>([]);
  const [selectedFile, setSelectedFile] = useState<FixtureFileSummary | null>(
    null
  );
  const [query, setQuery] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [fetching, setFetching] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [popoverOpen, setPopoverOpen] = useState(false);

  const [batchOpen, setBatchOpen] = useState(false);
  const [batchInput, setBatchInput] = useState("");
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchRows, setBatchRows] = useState<BatchRow[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleRefresh() {
      setReloadTick((t) => t + 1);
    }
    window.addEventListener("utility:fixtures-updated", handleRefresh);
    return () =>
      window.removeEventListener("utility:fixtures-updated", handleRefresh);
  }, []);

  useEffect(() => {
    let active = true;
    listFixtureProfiles()
      .then((list) => {
        if (!active) return;
        setProfiles(list);
        if (list.length > 0) {
          setSelectedProfileId((prev) =>
            prev !== null && list.some((p) => p.id === prev)
              ? prev
              : (list[0]?.id ?? null)
          );
        } else {
          setSelectedProfileId(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reloadTick]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null,
    [profiles, selectedProfileId]
  );

  useEffect(() => {
    if (!activeProfile) {
      setFiles([]);
      setSelectedFile(null);
      return;
    }
    writeStoredValue("utility.fixtures.profileId", String(activeProfile.id));
    let active = true;
    listFixtureFiles(activeProfile.id)
      .then((list) => {
        if (!active) return;
        setFiles(list);
        setSelectedFile((prev) =>
          prev && list.some((f) => f.id === prev.id) ? prev : null
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeProfile?.id, reloadTick]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const matchingFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? files.filter(
          (f) =>
            f.fileName.toLowerCase().includes(q) ||
            f.relativePath.toLowerCase().includes(q)
        )
      : files;
    return list.slice(0, 50);
  }, [files, query]);

  if (profiles.length === 0) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!activeProfile) return;
    const targetFile = selectedFile ?? matchingFiles[0] ?? null;
    if (!targetFile) {
      toast.error("Select or search a testcase file first");
      return;
    }
    if (!requestId.trim()) {
      toast.error("Enter a Request ID");
      return;
    }
    try {
      setFetching(true);
      const result = await compareFixture({
        profileId: activeProfile.id,
        fileId: targetFile.id,
        requestId: requestId.trim(),
      });
      setSelectedFile(targetFile);
      setQuery(targetFile.fileName);
      setDropdownOpen(false);
      setPopoverOpen(false);
      onCompared(result);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to fetch endpoint response"
      );
    } finally {
      setFetching(false);
    }
  }

  async function handleRunBatch(event: FormEvent) {
    event.preventDefault();
    if (!activeProfile) return;
    const pairs = parseBatchPairs(batchInput);
    if (pairs.length === 0) {
      toast.error("Enter one 'testcase, requestId' pair per line");
      return;
    }

    setBatchRunning(true);
    setBatchRows([]);
    const results: BatchRow[] = [];

    for (let index = 0; index < pairs.length; index += 1) {
      const pair = pairs[index];
      if (!pair) continue;
      const needle = pair.testcase.toLowerCase();
      const matched =
        files.find((f) => f.fileName.toLowerCase() === needle) ??
        files.find((f) => f.fileName.toLowerCase().includes(needle));

      const key = `${index}:${pair.testcase}:${pair.requestId}`;
      if (!matched) {
        results.push({
          key,
          fileName: pair.testcase,
          requestId: pair.requestId,
          status: "error",
          message: "Testcase file not found",
        });
        setBatchRows([...results]);
        continue;
      }

      try {
        const res = await compareFixture({
          profileId: activeProfile.id,
          fileId: matched.id,
          requestId: pair.requestId,
        });
        const diffCount = countDiffs(res.expectedText, res.actualText);
        results.push(
          diffCount === 0
            ? {
                key,
                fileName: matched.fileName,
                requestId: pair.requestId,
                status: "match",
                result: res,
              }
            : {
                key,
                fileName: matched.fileName,
                requestId: pair.requestId,
                status: "diff",
                diffCount,
                result: res,
              }
        );
      } catch (err) {
        results.push({
          key,
          fileName: matched.fileName,
          requestId: pair.requestId,
          status: "error",
          message: err instanceof Error ? err.message : "Request failed",
        });
      }
      setBatchRows([...results]);
    }
    setBatchRunning(false);
  }

  return (
    <>
      <PopoverPrimitive.Root
        open={popoverOpen}
        onOpenChange={(open) => {
          setPopoverOpen(open);
          if (!open) setDropdownOpen(false);
        }}
      >
        <PopoverPrimitive.Trigger asChild>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn(
              "h-8 gap-1.5 px-2.5 text-xs",
              popoverOpen &&
                "border-[#9eb7e5] bg-[#f4f8ff] text-[#244a86] hover:bg-[#e9f1fb] dark:bg-[#9eb7e5]/15 dark:text-[#b9cdf0]"
            )}
          >
            <FileText className="size-3.5" />
            Load testcase
            <ChevronDown
              className={cn(
                "size-3.5 transition-transform",
                popoverOpen && "rotate-180"
              )}
            />
          </Button>
        </PopoverPrimitive.Trigger>

        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Content
            align="end"
            sideOffset={8}
            collisionPadding={10}
            className="z-[60] w-[336px] rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-xl outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          >
            <form onSubmit={handleSubmit}>
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <FileText className="size-3.5 text-[#4f6f9f]" />
                  Fetch testcase
                </div>
                <span className="text-[10.5px] text-muted-foreground">
                  Fills both panes
                </span>
              </div>

              {profiles.length > 1 && (
                <div className="mb-2.5 space-y-1.5">
                  <Label
                    htmlFor="fixture-profile"
                    className="text-[11px] text-muted-foreground"
                  >
                    Feature profile
                  </Label>
                  <Select
                    value={activeProfile ? String(activeProfile.id) : ""}
                    onValueChange={(val) => setSelectedProfileId(Number(val))}
                  >
                    <SelectTrigger
                      id="fixture-profile"
                      className="h-8 w-full text-xs"
                    >
                      <SelectValue placeholder="Feature" />
                    </SelectTrigger>
                    <SelectContent position="popper" className="z-[70]">
                      {profiles.map((p) => (
                        <SelectItem
                          key={p.id}
                          value={String(p.id)}
                          className="text-xs"
                        >
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label
                  htmlFor="fixture-search"
                  className="text-[11px] text-muted-foreground"
                >
                  Search testcase
                </Label>
                <div ref={containerRef} className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="fixture-search"
                    value={query}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setSelectedFile(null);
                      setDropdownOpen(true);
                    }}
                    placeholder="Search testcase..."
                    aria-label="Search testcase"
                    className="h-8 w-full rounded-lg pr-7 pl-8 text-xs"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setSelectedFile(null);
                        setDropdownOpen(true);
                      }}
                      aria-label="Clear testcase search"
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}

                  {dropdownOpen && (
                    <div className="absolute top-full right-0 left-0 z-50 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg">
                      {files.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-muted-foreground">
                          No `.zip` fixtures uploaded for{" "}
                          {activeProfile?.name}. Upload in Settings.
                        </div>
                      ) : matchingFiles.length === 0 ? (
                        <div className="px-3 py-2.5 text-xs text-muted-foreground">
                          No testcase matches "{query}"
                        </div>
                      ) : (
                        matchingFiles.map((file) => {
                          const isSelected = selectedFile?.id === file.id;
                          return (
                            <button
                              key={file.id}
                              type="button"
                              onClick={() => {
                                setSelectedFile(file);
                                setQuery(file.fileName);
                                setDropdownOpen(false);
                              }}
                              className={cn(
                                "flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
                                isSelected
                                  ? "bg-accent font-medium text-accent-foreground"
                                  : "text-popover-foreground hover:bg-muted"
                              )}
                            >
                              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate font-mono">
                                {file.fileName}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-1.5">
                <Input
                  value={requestId}
                  onChange={(e) => setRequestId(e.target.value)}
                  placeholder="Request ID"
                  aria-label="Request ID"
                  className="h-8 min-w-0 flex-1 rounded-lg font-mono text-xs"
                />

                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={fetching || !requestId.trim() || files.length === 0}
                  className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
                >
                  {fetching && <Loader2 className="size-3.5 animate-spin" />}
                  {fetching ? "Fetching..." : "Fetch"}
                </Button>

                <HoverTooltip
                  label="Batch check multiple testcases"
                  side="bottom"
                >
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={files.length === 0}
                    onClick={() => {
                      setPopoverOpen(false);
                      setBatchOpen(true);
                    }}
                    aria-label="Batch check"
                    className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    <ListChecks className="size-4" />
                  </Button>
                </HoverTooltip>
              </div>

              <div className="mt-3 flex items-start gap-1.5 border-t border-border pt-2.5 text-[11px] leading-snug text-muted-foreground">
                <Info className="mt-0.5 size-3 shrink-0" />
                <span>
                  Fetch loads expected &amp; actual output and compares them
                  automatically.
                </span>
              </div>
            </form>
          </PopoverPrimitive.Content>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>

      <Dialog open={batchOpen} onOpenChange={setBatchOpen}>
        <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Batch Check ({activeProfile?.name})</DialogTitle>
            <DialogDescription>
              Paste one <code className="font-mono">testcase, requestId</code>{" "}
              per line. Click any diff row to open it in JSON Diff.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRunBatch} className="space-y-2.5">
            <div className="space-y-1">
              <Label htmlFor="batch-pairs" className="text-xs">
                Testcases &amp; Request IDs
              </Label>
              <Textarea
                id="batch-pairs"
                value={batchInput}
                onChange={(e) => setBatchInput(e.target.value)}
                rows={4}
                placeholder={"TC_01_login.txt, REQ-101\nTC_02_profile.txt, REQ-102"}
                className="font-mono text-xs"
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={batchRunning}>
                {batchRunning && (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                )}
                {batchRunning ? "Checking..." : "Run Batch"}
              </Button>
            </div>
          </form>

          {batchRows.length > 0 && (
            <div className="max-h-60 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border/70">
              {batchRows.map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono font-medium text-foreground">
                      {row.fileName}
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">
                      {row.requestId}
                    </div>
                  </div>
                  {row.status === "match" ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-3" />
                      Match
                    </span>
                  ) : row.status === "diff" ? (
                    <button
                      type="button"
                      onClick={() => {
                        onCompared(row.result);
                        setBatchOpen(false);
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                    >
                      {row.diffCount} {row.diffCount === 1 ? "diff" : "diffs"} ·
                      Inspect
                    </button>
                  ) : (
                    <span
                      title={row.message}
                      className="inline-flex max-w-52 items-center gap-1 truncate rounded-md bg-destructive/15 px-2 py-0.5 font-medium text-destructive"
                    >
                      <AlertCircle className="size-3 shrink-0" />
                      <span className="truncate">{row.message}</span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
