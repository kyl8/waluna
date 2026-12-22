import * as React from "react";

import { cn } from "@/lib/utils";

export interface SwitchProps
	extends Omit<
		React.ButtonHTMLAttributes<HTMLButtonElement>,
		"onChange" | "value"
	> {
	checked?: boolean;
	defaultChecked?: boolean;
	onCheckedChange?: (checked: boolean) => void;
	required?: boolean;
	size?: "sm" | "default";
	value?: string;
}

const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
	{
		className,
		size = "default",
		checked: checkedProp,
		defaultChecked = false,
		onCheckedChange,
		onClick,
		disabled,
		required,
		...props
	},
	ref,
) {
	const isControlled = checkedProp !== undefined;
	const [uncontrolled, setUncontrolled] = React.useState(defaultChecked);
	const checked = isControlled ? checkedProp : uncontrolled;
	const state = checked ? "checked" : "unchecked";

	const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
		onClick?.(event);
		if (event.defaultPrevented || disabled) return;
		const next = !checked;
		if (!isControlled) setUncontrolled(next);
		onCheckedChange?.(next);
	};

	return (
		<button
			ref={ref}
			type="button"
			role="switch"
			aria-checked={checked}
			aria-required={required}
			data-slot="switch"
			data-size={size}
			data-state={state}
			data-disabled={disabled ? "" : undefined}
			disabled={disabled}
			onClick={handleClick}
			className={cn(
				"peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-input focus-visible:border-ring focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-white/[0.1] group/switch inline-flex shrink-0 items-center rounded-full border border-transparent shadow-xs transition-[background-color,border-color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-[1.15rem] data-[size=default]:w-8 data-[size=sm]:h-3.5 data-[size=sm]:w-6",
				className,
			)}
			{...props}
		>
			<span
				data-slot="switch-thumb"
				data-state={state}
				data-disabled={disabled ? "" : undefined}
				className={cn(
					"bg-background dark:data-[state=unchecked]:bg-zinc-400 dark:data-[state=checked]:bg-primary-foreground pointer-events-none block rounded-full ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0",
				)}
			/>
		</button>
	);
});

export { Switch };
