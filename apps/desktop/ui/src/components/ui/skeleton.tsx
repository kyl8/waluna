import LoadingSkeleton, { type SkeletonProps } from "react-loading-skeleton";

function Skeleton(props: SkeletonProps) {
	return <LoadingSkeleton {...props} />;
}

export { Skeleton };
