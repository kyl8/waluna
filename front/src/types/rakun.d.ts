declare module "@lowlighter/rakun" {
	interface RakunResult {
		filename: string;
		name?: string;
		episode?: string;
		season?: string;
		resolution?: string;
		codecs?: string;
		source?: string;
		subber?: string;
		audio?: string;
		subtitles?: string;
		hash?: string;
		extension?: string;
		website?: string;
		meta?: string;
		distributor?: string;
		movie?: string;
		part?: string;
		[key: string]: string | undefined;
	}

	const Parser: {
		parse(filename: string, options?: Record<string, unknown>): RakunResult;
	};
	export default Parser;
}
