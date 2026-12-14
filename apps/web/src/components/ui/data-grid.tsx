import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Eye,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface DataGridColumn<T> {
  id: string;
  header: string;
  accessorKey?: keyof T;
  accessorFn?: (row: T) => string | number | null | undefined;
  cell?: (row: T) => ReactNode;
  width?: string;
  sortable?: boolean;
  filterable?: boolean;
  hideable?: boolean;
  align?: "left" | "center" | "right";
  excludeFromExport?: boolean;
}

export interface DataGridProps<T extends { id: string | number }> {
  title: string;
  data: T[];
  columns: DataGridColumn<T>[];
  loading?: boolean;
  emptyMessage?: string;
  pageSizeOptions?: number[];
  defaultPageSize?: number;
  selectable?: boolean;
  onAdd?: () => void;
  addTooltip?: string;
  onRefresh?: () => void;
  onDeleteSelected?: (selectedRows: T[]) => void;
  exportFileName?: string;
  scrollHeightClassName?: string;
}

type SortDirection = "asc" | "desc" | null;

export function DataGrid<T extends { id: string | number }>({
  title,
  data,
  columns,
  loading = false,
  emptyMessage = "No Record Found",
  pageSizeOptions = [10, 25, 50, 100],
  defaultPageSize = 10,
  selectable = true,
  onAdd,
  addTooltip = "Add Record",
  onRefresh,
  onDeleteSelected,
  exportFileName = "export",
  scrollHeightClassName = "h-[calc(100svh-224px)] min-h-[360px]",
}: DataGridProps<T>) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Record<string | number, boolean>>({});
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenCols[col.id]),
    [columns, hiddenCols]
  );

  const hiddenCount = useMemo(
    () => columns.filter((col) => hiddenCols[col.id]).length,
    [columns, hiddenCols]
  );

  function getCellValue(row: T, col: DataGridColumn<T>): string {
    if (col.accessorFn) {
      const val = col.accessorFn(row);
      return val === null || val === undefined ? "" : String(val);
    }
    if (col.accessorKey) {
      const val = row[col.accessorKey];
      return val === null || val === undefined ? "" : String(val);
    }
    return "";
  }

  const filteredData = useMemo(() => {
    const activeFilters = Object.entries(filters).filter(
      ([, v]) => v.trim() !== ""
    );
    if (activeFilters.length === 0) return data;

    return data.filter((row) =>
      activeFilters.every(([colId, query]) => {
        const col = columns.find((c) => c.id === colId);
        if (!col) return true;
        return getCellValue(row, col)
          .toLowerCase()
          .includes(query.trim().toLowerCase());
      })
    );
  }, [data, filters, columns]);

  const sortedData = useMemo(() => {
    if (!sortCol || !sortDir) return filteredData;
    const col = columns.find((c) => c.id === sortCol);
    if (!col) return filteredData;

    return [...filteredData].sort((a, b) => {
      const av = getCellValue(a, col).toLowerCase();
      const bv = getCellValue(b, col).toLowerCase();
      if (av < bv) return sortDir === "asc" ? -1 : 1;
      if (av > bv) return sortDir === "asc" ? 1 : -1;
      return 0;
    });
  }, [filteredData, sortCol, sortDir, columns]);

  const totalRecords = sortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const currentPage = Math.min(page, totalPages);

  const pagedData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, currentPage, pageSize]);

  const selectedRows = useMemo(
    () => data.filter((row) => selectedIds[row.id]),
    [data, selectedIds]
  );

  const allPageSelected =
    pagedData.length > 0 && pagedData.every((row) => selectedIds[row.id]);

  function handleSortClick(colId: string) {
    if (sortCol !== colId) {
      setSortCol(colId);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortCol(null);
      setSortDir(null);
    }
  }

  function handleFilterChange(colId: string, value: string) {
    setFilters((prev) => ({ ...prev, [colId]: value }));
    setSelectedIds({});
    setPage(1);
  }

  function toggleSelectAllPage(checked: boolean) {
    setSelectedIds((prev) => {
      const next = { ...prev };
      for (const row of pagedData) {
        if (checked) {
          next[row.id] = true;
        } else {
          delete next[row.id];
        }
      }
      return next;
    });
  }

  function toggleSelectRow(id: string | number, checked: boolean) {
    setSelectedIds((prev) => {
      const next = { ...prev };
      if (checked) {
        next[id] = true;
      } else {
        delete next[id];
      }
      return next;
    });
  }

  function handleRefresh() {
    setFilters({});
    setSortCol(null);
    setSortDir(null);
    setSelectedIds({});
    setPage(1);
    onRefresh?.();
  }

  function handleExportCsv() {
    const exportCols = visibleColumns.filter((c) => !c.excludeFromExport);
    const headerLine = exportCols.map((c) => `"${c.header}"`).join(",");
    const rows = sortedData.map((row) =>
      exportCols
        .map((c) => `"${getCellValue(row, c).replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = [headerLine, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportFileName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const gridTemplateColumns = useMemo(() => {
    const cols: string[] = [];
    if (selectable) cols.push("52px");
    for (const col of visibleColumns) {
      cols.push(col.width ?? "minmax(150px, 1fr)");
    }
    return cols.join(" ");
  }, [selectable, visibleColumns]);

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const start = Math.max(1, currentPage - 2);
    const end = Math.min(totalPages, start + 4);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }, [currentPage, totalPages]);

  return (
    <section
      role="grid"
      aria-label={title}
      className="w-full bg-background"
    >
      {/* Toolbar */}
      <header className="flex min-h-[48px] flex-wrap items-center justify-between gap-3 bg-background pb-3">
        <div className="flex items-center gap-3">
          <h2 className="text-[14px] font-semibold text-foreground">{title}</h2>
          {selectedRows.length > 0 && (
            <span className="rounded-[7px] bg-primary/10 px-2 py-0.5 text-[12.25px] font-semibold text-primary">
              {selectedRows.length} Record(s) Selected
            </span>
          )}
        </div>

        <div className="flex items-center gap-[10px]">
          {onAdd && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={addTooltip}
                  onClick={onAdd}
                  className="size-[35px] rounded-[7px] border-primary/40 bg-transparent text-primary hover:bg-primary/10 hover:text-primary"
                >
                  <Plus className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-primary text-primary-foreground">
                {addTooltip}
              </TooltipContent>
            </Tooltip>
          )}

          {onDeleteSelected && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Delete Selected Record"
                  disabled={selectedRows.length === 0}
                  onClick={() => onDeleteSelected(selectedRows)}
                  className="size-[35px] rounded-[7px] border-primary/40 bg-transparent text-primary hover:bg-primary/10 hover:text-primary disabled:opacity-40"
                >
                  <Trash2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-primary text-primary-foreground">
                Delete Selected Record
              </TooltipContent>
            </Tooltip>
          )}

          {onRefresh && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Refresh"
                  onClick={handleRefresh}
                  className="size-[35px] rounded-[7px] border-primary/40 bg-transparent text-primary hover:bg-primary/10 hover:text-primary"
                >
                  <RotateCcw className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-primary text-primary-foreground">
                Refresh
              </TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Export to CSV"
                onClick={handleExportCsv}
                className="size-[35px] rounded-[7px] border-primary/40 bg-transparent text-primary hover:bg-primary/10 hover:text-primary"
              >
                <Download className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="bg-primary text-primary-foreground">
              Export to CSV
            </TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Column Hiding"
                    className="h-[35px] w-[48px] gap-1 rounded-[7px] border-primary/40 bg-transparent px-2 text-[12.25px] font-semibold text-primary hover:bg-primary/10 hover:text-primary"
                  >
                    <Eye className="size-4" />
                    <span>{hiddenCount}</span>
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-primary text-primary-foreground">
                Column Hiding
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-[214px]">
              <DropdownMenuLabel className="text-[14px] font-semibold text-primary">
                Visible columns
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {columns
                .filter((col) => col.hideable !== false)
                .map((col) => (
                  <DropdownMenuCheckboxItem
                    key={col.id}
                    checked={!hiddenCols[col.id]}
                    onCheckedChange={(checked) =>
                      setHiddenCols((prev) => ({
                        ...prev,
                        [col.id]: !checked,
                      }))
                    }
                  >
                    {col.header}
                  </DropdownMenuCheckboxItem>
                ))}
              <DropdownMenuSeparator />
              <div className="flex justify-end gap-2 p-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 border-primary/40 px-2 text-xs text-primary hover:bg-primary/10"
                  onClick={() => setHiddenCols({})}
                >
                  Show All
                </Button>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Scrollable Grid Region (fixed height with sticky header + filter row) */}
      <div
        tabIndex={0}
        className={cn(
          "grid-auto-scrollbar overflow-auto pr-1 pb-1 focus:outline-none",
          scrollHeightClassName
        )}
      >
        <div className="w-fit min-w-full">
          <div className="sticky top-0 z-10 bg-background pb-[6px]">
            {/* Header Row */}
            <div
              role="row"
              style={{ gridTemplateColumns }}
              className="grid"
            >
              {selectable && (
                <div
                  role="columnheader"
                  className="flex h-[42px] items-center justify-center rounded-l-[7px] border-r border-[#DBDDDF] bg-[#F6F8FC] px-3 dark:border-border dark:bg-muted"
                >
                  <Checkbox
                    checked={allPageSelected}
                    onCheckedChange={(checked) =>
                      toggleSelectAllPage(Boolean(checked))
                    }
                    aria-label="Select all rows on page"
                  />
                </div>
              )}

              {visibleColumns.map((col, idx) => {
                const isFirst = !selectable && idx === 0;
                const isLast = idx === visibleColumns.length - 1;
                const isSorted = sortCol === col.id ? sortDir : null;
                const canSort = col.sortable !== false;

                return (
                  <div
                    key={col.id}
                    role="columnheader"
                    aria-sort={
                      isSorted === "asc"
                        ? "ascending"
                        : isSorted === "desc"
                          ? "descending"
                          : "none"
                    }
                    className={cn(
                      "flex h-[42px] items-center justify-between bg-[#F6F8FC] px-3 text-[13px] font-semibold text-foreground dark:bg-muted",
                      !isLast && "border-r border-[#DBDDDF] dark:border-border",
                      isFirst && "rounded-l-[7px]",
                      isLast && "rounded-r-[7px]"
                    )}
                  >
                    <span className="truncate">{col.header}</span>
                    {canSort && (
                      <button
                        type="button"
                        onClick={() => handleSortClick(col.id)}
                        aria-label={`Sort by ${col.header}`}
                        className={cn(
                          "ml-1.5 shrink-0 cursor-pointer border-0 bg-transparent p-0 text-foreground transition-opacity",
                          isSorted
                            ? "opacity-100"
                            : "opacity-55 hover:opacity-90"
                        )}
                      >
                      {isSorted === "desc" ? (
                        <ArrowDown className="size-3.5" />
                      ) : (
                        <ArrowUp className="size-3.5" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Quick Filter Row */}
          <div
            role="row"
            style={{ gridTemplateColumns }}
            className="mt-[10px] grid"
          >
            {selectable && (
              <div className="h-[34px] rounded-l-[7px] border border-r-0 border-[#DBDDDF] bg-background dark:border-border" />
            )}

            {visibleColumns.map((col, idx) => {
              const isFirst = !selectable && idx === 0;
              const isLast = idx === visibleColumns.length - 1;
              const canFilter = col.filterable !== false;
              const val = filters[col.id] ?? "";

              return (
                <div
                  key={col.id}
                  className={cn(
                    "flex h-[34px] items-center gap-1.5 border border-[#DBDDDF] bg-background px-3 dark:border-border",
                    !isLast && "border-r-0",
                    isFirst && "rounded-l-[7px]",
                    isLast && "rounded-r-[7px]"
                  )}
                >
                  {canFilter && (
                    <>
                      <Search className="size-3.5 shrink-0 text-muted-foreground" />
                      <input
                        type="text"
                        value={val}
                        onChange={(e) =>
                          handleFilterChange(col.id, e.target.value)
                        }
                        placeholder="Search..."
                        aria-label={`Filter ${col.header}`}
                        className="min-w-0 flex-1 border-0 bg-transparent text-[12.25px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                      />
                      {val !== "" && (
                        <button
                          type="button"
                          onClick={() => handleFilterChange(col.id, "")}
                          aria-label={`Clear ${col.header} filter`}
                          className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
            </div>
          </div>

          {/* Body Card Rows */}
          <div role="rowgroup" className="mt-[4px] flex flex-col gap-[6px]">
            {loading ? (
              <div className="grid min-h-[240px] place-items-center text-[14px] text-muted-foreground">
                Loading records...
              </div>
            ) : pagedData.length === 0 ? (
              <div className="grid min-h-[240px] place-items-center text-[14px] text-foreground">
                {emptyMessage}
              </div>
            ) : (
              pagedData.map((row, rowIndex) => {
                const isEven = rowIndex % 2 === 1;
                const isSelected = Boolean(selectedIds[row.id]);
                return (
                  <div
                    key={row.id}
                    role="row"
                    style={{ gridTemplateColumns }}
                    className={cn(
                      "grid min-h-[46px] items-center rounded-[12px] shadow-[inset_0_0_0_1px_#DBDDDF] dark:shadow-[inset_0_0_0_1px_#27272A]",
                      isSelected
                        ? "bg-primary/5 shadow-[inset_0_0_0_1px_var(--primary)] dark:bg-primary/15"
                        : isEven
                          ? "bg-[#F9FBFD] dark:bg-muted/40"
                          : "bg-background"
                    )}
                  >
                    {selectable && (
                      <div
                        role="gridcell"
                        className="flex min-h-[46px] items-center justify-center px-3"
                      >
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={(checked) =>
                            toggleSelectRow(row.id, Boolean(checked))
                          }
                          aria-label="Select row"
                        />
                      </div>
                    )}

                    {visibleColumns.map((col) => (
                      <div
                        key={col.id}
                        role="gridcell"
                        className={cn(
                          "flex min-h-[46px] items-center overflow-hidden px-3 text-[12.5px] text-foreground",
                          col.align === "center" && "justify-center",
                          col.align === "right" && "justify-end"
                        )}
                      >
                        {col.cell ? (
                          col.cell(row)
                        ) : (
                          <span className="truncate">
                            {getCellValue(row, col) || "—"}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Footer & Paginator */}
      <footer className="mt-3 flex flex-wrap items-center justify-between gap-4 border-t border-[#EEEEF0] bg-background pt-3.5 dark:border-border">
        <div className="flex items-center gap-1.5 text-sm font-bold text-foreground">
          <span>Total Records :</span>
          <span className="tabular-nums">{totalRecords}</span>
        </div>

        <nav
          aria-label="Pagination"
          className="flex flex-wrap items-center gap-2"
        >
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-[7px] border-[#DBDDDF] text-primary hover:bg-primary/10 hover:text-primary disabled:opacity-40 dark:border-border"
              disabled={currentPage <= 1}
              onClick={() => setPage(1)}
              aria-label="First page"
            >
              <ChevronsLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-[7px] border-[#DBDDDF] text-primary hover:bg-primary/10 hover:text-primary disabled:opacity-40 dark:border-border"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </Button>

            <div className="flex items-center gap-1 px-1">
              {pageNumbers.map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setPage(num)}
                  aria-current={num === currentPage ? "page" : undefined}
                  className={cn(
                    "size-7 cursor-pointer rounded-full text-[12.5px] font-medium transition-colors",
                    num === currentPage
                      ? "bg-primary text-primary-foreground"
                      : "bg-transparent text-foreground hover:bg-primary/10"
                  )}
                >
                  {num}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-[7px] border-[#DBDDDF] text-primary hover:bg-primary/10 hover:text-primary disabled:opacity-40 dark:border-border"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8 rounded-[7px] border-[#DBDDDF] text-primary hover:bg-primary/10 hover:text-primary disabled:opacity-40 dark:border-border"
              disabled={currentPage >= totalPages}
              onClick={() => setPage(totalPages)}
              aria-label="Last page"
            >
              <ChevronsRight className="size-4" />
            </Button>
          </div>

          <div className="flex items-center gap-2 border-l border-[#EEEEF0] pl-2 dark:border-border">
            <Select
              value={String(currentPage)}
              onValueChange={(v) => setPage(Number(v))}
            >
              <SelectTrigger
                aria-label="Jump to page"
                className="h-8 w-[84px] rounded-[7px] border-[#DBDDDF] px-2.5 text-[12.5px] text-foreground dark:border-border"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                  (p) => (
                    <SelectItem key={p} value={String(p)}>
                      {p} of {totalPages}
                    </SelectItem>
                  )
                )}
              </SelectContent>
            </Select>

            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                setPageSize(Number(v));
                setPage(1);
              }}
            >
              <SelectTrigger
                aria-label="Rows per page"
                className="h-8 w-[76px] rounded-[7px] border-[#DBDDDF] px-2.5 text-[12.5px] text-foreground dark:border-border"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((opt) => (
                  <SelectItem key={opt} value={String(opt)}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </nav>
      </footer>
    </section>
  );
}
