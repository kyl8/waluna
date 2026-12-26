import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import {
	applyAppearancePreferencesToDocument,
	getAppearancePreferences,
	updateAppearancePreferences,
} from "@/lib/settings";
import { hydrateCustomFonts } from "@/lib/ui-fonts";

type Theme = "dark" | "light" | "system";

type ThemeProviderProps = {
	children: React.ReactNode;
	defaultTheme?: Theme;
};

type ThemeProviderState = {
	theme: Theme;
	setTheme: (theme: Theme) => void;
};

const initialState: ThemeProviderState = {
	theme: "system",
	setTheme: () => null,
};

const ThemeProviderContext = createContext<ThemeProviderState>(initialState);

export function ThemeProvider({
	children,
	defaultTheme = "system",
	...props
}: ThemeProviderProps) {
	// Inicializa apenas com o valor padrão para evitar mismatch de hidratação
	const [theme, setTheme] = useState<Theme>(defaultTheme);

	// Carrega o tema e fontes customizadas apenas após a montagem no cliente
	useEffect(() => {
		const appearance = getAppearancePreferences();
		setTheme(appearance.theme);
		applyAppearancePreferencesToDocument(appearance);
		void hydrateCustomFonts().then(() => {
			applyAppearancePreferencesToDocument(getAppearancePreferences());
		});
	}, []);

	useEffect(() => {
		const root = window.document.documentElement;
		root.classList.remove("light", "dark");

		if (theme === "system") {
			const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")
				.matches
				? "dark"
				: "light";
			root.classList.add(systemTheme);
			return;
		}

		root.classList.add(theme);
	}, [theme]);

	const changeTheme = useCallback((nextTheme: Theme) => {
		updateAppearancePreferences({ theme: nextTheme });
		setTheme(nextTheme);
	}, []);
	const value = useMemo(
		() => ({ theme, setTheme: changeTheme }),
		[changeTheme, theme],
	);

	return (
		<ThemeProviderContext.Provider {...props} value={value}>
			{children}
		</ThemeProviderContext.Provider>
	);
}

export const useTheme = () => {
	const context = useContext(ThemeProviderContext);
	if (context === undefined)
		throw new Error("useTheme must be used within a ThemeProvider");
	return context;
};
