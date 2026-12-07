import { useRef, useSyncExternalStore } from "react";

type SnapshotSelector<Snapshot, Selection> = (snapshot: Snapshot) => Selection;
type EqualityFn<Selection> = (left: Selection, right: Selection) => boolean;

export function useSyncExternalStoreWithSelector<Snapshot, Selection>(
	subscribe: (onStoreChange: () => void) => () => void,
	getSnapshot: () => Snapshot,
	getServerSnapshot: (() => Snapshot) | undefined,
	selector: SnapshotSelector<Snapshot, Selection>,
	isEqual?: EqualityFn<Selection>,
): Selection {
	const snapshot = useSyncExternalStore(
		subscribe,
		getSnapshot,
		getServerSnapshot ?? getSnapshot,
	);
	const selected = selector(snapshot);
	const previous = useRef<Selection>(selected);

	if (!isEqual || !isEqual(previous.current, selected)) {
		previous.current = selected;
	}

	return previous.current;
}
