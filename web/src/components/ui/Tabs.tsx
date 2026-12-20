import * as RT from '@radix-ui/react-tabs';
import { cn } from '@/lib/cn';

export const Tabs = RT.Root;

export function TabsList({ className, ...props }: RT.TabsListProps) {
  return <RT.List className={cn('inline-flex max-w-full gap-1 overflow-x-auto rounded-lg bg-surface-2 p-1', className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: RT.TabsTriggerProps) {
  return (
    <RT.Trigger
      className={cn(
        'transition-ui inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md px-4 text-sm font-medium text-muted-foreground hover:text-foreground data-[state=active]:bg-surface data-[state=active]:text-foreground data-[state=active]:shadow-sm',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: RT.TabsContentProps) {
  return <RT.Content className={cn('mt-4', className)} {...props} />;
}
