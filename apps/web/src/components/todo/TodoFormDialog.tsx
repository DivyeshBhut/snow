import { Trash2 } from "lucide-react";
import {
  PRIORITIES,
  PRIORITY_META,
  STATUS_COLUMNS,
} from "@/components/todo/todoConstants";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DueDatePicker } from "@/components/ui/due-date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ReminderTimePicker } from "@/components/ui/reminder-time-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  todoPrioritySchema,
  todoStatusSchema,
  type Todo,
  type TodoPriority,
  type TodoStatus,
} from "@/lib/todosApi";
import { cn } from "@/lib/utils";

interface TodoFormDialogProps {
  open: boolean;
  editingTodo: Todo | null;
  saving: boolean;
  title: string;
  description: string;
  status: TodoStatus;
  priority: TodoPriority;
  dueLabel: string;
  estimate: string;
  reminderTime: string;
  onOpenChange: (open: boolean) => void;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onStatusChange: (value: TodoStatus) => void;
  onPriorityChange: (value: TodoPriority) => void;
  onDueLabelChange: (value: string) => void;
  onEstimateChange: (value: string) => void;
  onReminderTimeChange: (value: string) => void;
  onSave: () => void;
  onDeleteRequest: (todo: Todo) => void;
}

export function TodoFormDialog({
  open,
  editingTodo,
  saving,
  title,
  description,
  status,
  priority,
  dueLabel,
  estimate,
  reminderTime,
  onOpenChange,
  onTitleChange,
  onDescriptionChange,
  onStatusChange,
  onPriorityChange,
  onDueLabelChange,
  onEstimateChange,
  onReminderTimeChange,
  onSave,
  onDeleteRequest,
}: TodoFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editingTodo ? "Edit Task" : "Add Task"}</DialogTitle>
          <DialogDescription>
            {editingTodo
              ? "Update details, status, or priority for this task."
              : "Create a new task on your board."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="todo-form-title">Title</Label>
            <Input
              id="todo-form-title"
              autoFocus
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSave();
              }}
              placeholder="What needs to get done?"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="todo-form-desc">Notes</Label>
            <Textarea
              id="todo-form-desc"
              rows={3}
              value={description}
              onChange={(e) => onDescriptionChange(e.target.value)}
              placeholder="Optional notes..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="todo-form-status">Status</Label>
              <Select
                value={status}
                onValueChange={(value) => {
                  const parsed = todoStatusSchema.safeParse(value);
                  if (parsed.success) onStatusChange(parsed.data);
                }}
              >
                <SelectTrigger id="todo-form-status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {STATUS_COLUMNS.map((col) => (
                    <SelectItem key={col.id} value={col.id}>
                      <span className={cn("size-2 rounded-full", col.dotClass)} />
                      <span>{col.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="todo-form-priority">Priority</Label>
              <Select
                value={priority}
                onValueChange={(value) => {
                  const parsed = todoPrioritySchema.safeParse(value);
                  if (parsed.success) onPriorityChange(parsed.data);
                }}
              >
                <SelectTrigger id="todo-form-priority" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      <span
                        className={cn(
                          "size-2.5 shrink-0 rounded-full border-[2px] bg-transparent",
                          PRIORITY_META[p].ringClass
                        )}
                      />
                      <span>{PRIORITY_META[p].label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="todo-form-due">Due</Label>
              <DueDatePicker
                id="todo-form-due"
                value={dueLabel}
                onChange={onDueLabelChange}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="todo-form-estimate">Estimate</Label>
              <Input
                id="todo-form-estimate"
                value={estimate}
                onChange={(e) => onEstimateChange(e.target.value)}
                placeholder="15m or 1h 30m"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="todo-form-reminder">Reminder time</Label>
            <ReminderTimePicker
              id="todo-form-reminder"
              value={reminderTime}
              onChange={onReminderTimeChange}
            />
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between sm:justify-between">
          {editingTodo ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="cursor-pointer text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
              onClick={() => onDeleteRequest(editingTodo)}
            >
              <Trash2 className="size-3.5" />
              Delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || !title.trim()}
              onClick={onSave}
            >
              {editingTodo ? "Save" : "Add task"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
