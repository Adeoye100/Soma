import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { useMagneticHover } from "../../../utils/animeMotion"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none text-sm font-medium font-sans transition-[color,background-color,border-color,transform] duration-150 ease-ui active:scale-[0.97] motion-reduce:transform-none touch-manipulation [@media(pointer:coarse)]:min-h-10 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground border-primary hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground border-destructive hover:bg-destructive/90",
        outline:
          "border-border bg-surface-1 text-text-1 hover:border-foreground/50 hover:bg-surface-2",
        secondary:
          "bg-surface-2 text-text-1 border-border hover:bg-surface-3 hover:border-foreground/40",
        ghost:
          "border-transparent text-text-2 hover:text-text-1 hover:bg-surface-2 hover:border-border",
        link: "border-transparent text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 text-xs sm:text-sm has-[>svg]:px-3.5",
        sm: "h-8 px-3 text-xs has-[>svg]:px-2.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-10 px-5 text-sm has-[>svg]:px-4",
        icon: "size-9 p-0",
        "icon-sm": "size-8 p-0 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-10 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
  magnetic?: boolean
  magneticStrength?: number
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  loading = false,
  magnetic = false,
  magneticStrength = 5,
  disabled,
  children,
  ref,
  ...props
}: ButtonProps) {
  const magneticRef = useMagneticHover<HTMLButtonElement>({
    strength: magneticStrength,
    disabled: !magnetic || Boolean(disabled || loading),
  })

  const setRefs = (node: HTMLButtonElement | null) => {
    ;(magneticRef as React.MutableRefObject<HTMLButtonElement | null>).current = node
    if (typeof ref === "function") {
      ref(node)
    } else if (ref && "current" in ref) {
      ;(ref as React.MutableRefObject<HTMLButtonElement | null>).current = node
    }
  }

  if (asChild) {
    return (
      <Slot
        data-slot="button"
        data-variant={variant}
        data-size={size}
        aria-busy={loading ? "true" : undefined}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {children}
      </Slot>
    )
  }

  return (
    <button
      ref={setRefs}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      disabled={disabled || loading}
      aria-busy={loading ? "true" : undefined}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}

export { Button, buttonVariants }
