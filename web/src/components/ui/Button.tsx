import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export const buttonVariants = cva(
  'transition-ui inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold disabled:cursor-not-allowed disabled:border-border disabled:bg-none disabled:bg-surface-2 disabled:text-disabled-foreground disabled:shadow-none aria-disabled:cursor-not-allowed',
  {
    variants: {
      variant: {
        primary: 'bg-cta text-on-cta hover:brightness-110 active:brightness-95',
        secondary: 'border border-border-strong bg-surface text-foreground hover:bg-surface-2',
        ghost: 'bg-transparent text-foreground hover:bg-surface-2',
        ai: 'bg-ai text-on-ai hover:brightness-110 active:brightness-95',
        destructive: 'bg-danger text-on-danger hover:brightness-95',
      },
      size: {
        sm: 'h-9 px-3 text-sm pointer-coarse:h-11',
        md: 'h-11 px-5 text-base',
        lg: 'h-13 px-6 text-lg',
        icon: 'size-11 p-0',
        'icon-sm': 'size-9 p-0 pointer-coarse:size-11',
      },
      block: { true: 'w-full' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

/** Icon-only buttons (size icon / icon-sm) must receive an aria-label. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, block, asChild, loading, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size, block }), className)}
        disabled={asChild ? undefined : disabled || loading}
        aria-busy={loading || undefined}
        {...(!asChild && { type: props.type ?? 'button' })}
        {...props}
      >
        {loading && !asChild ? (
          <>
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            {children}
          </>
        ) : (
          children
        )}
      </Comp>
    );
  },
);
Button.displayName = 'Button';
