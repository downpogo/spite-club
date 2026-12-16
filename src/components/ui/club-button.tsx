import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cn } from "cn";

export type ClubButtonProps = ButtonPrimitive.Props & {
  tone?: "primary" | "secondary";
};

export function ClubButton({ className, tone = "primary", ...props }: ClubButtonProps) {
  return (
    <ButtonPrimitive
      type="button"
      className={cn("club-button", className)}
      data-tone={tone}
      {...props}
    />
  );
}
