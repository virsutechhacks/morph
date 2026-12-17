import { Switch as RadixSwitch } from "radix-ui";

/** On/off control. Always paired with a visible label via `id`/`aria-labelledby` by the caller. */
export function Switch({
  checked,
  onCheckedChange,
  id,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <RadixSwitch.Root
      {...(id ? { id } : {})}
      checked={checked}
      disabled={disabled ?? false}
      onCheckedChange={onCheckedChange}
      className="morph-focusable relative inline-flex h-5 w-8 shrink-0 items-center rounded-full border border-border bg-hover transition-colors duration-(--morph-duration-press) ease-standard data-[state=checked]:border-accent data-[state=checked]:bg-accent disabled:opacity-50"
    >
      <RadixSwitch.Thumb className="block size-3.5 translate-x-[2px] rounded-full bg-canvas shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-transform duration-(--morph-duration-press) ease-standard data-[state=checked]:translate-x-[14px]" />
    </RadixSwitch.Root>
  );
}
