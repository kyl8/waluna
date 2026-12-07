type MaybePromise<T> = T | Promise<T>;

type FunctionValidator<TInput, TOutput> = (
	input: TInput,
) => MaybePromise<TOutput>;

type SchemaLike = {
	_input?: unknown;
	_output?: unknown;
	parse?: (input: unknown) => unknown;
	parseAsync?: (input: unknown) => Promise<unknown>;
};

type SchemaInput<TSchema> = TSchema extends { _input: infer TInput }
	? TInput
	: unknown;

type SchemaOutput<TSchema> = TSchema extends { _output: infer TOutput }
	? TOutput
	: SchemaInput<TSchema>;

type ServerFnOptions<TInput> = { data: TInput };
type ServerFnResult<TResult> = Promise<Awaited<TResult>>;

interface ValidatedClientFnBuilder<TInput, TData> {
	handler<TResult>(
		handler: (context: { data: TData }) => MaybePromise<TResult>,
	): (options: ServerFnOptions<TInput>) => ServerFnResult<TResult>;
}

interface ClientFnBuilder {
	inputValidator<TInput, TOutput>(
		validator: FunctionValidator<TInput, TOutput>,
	): ValidatedClientFnBuilder<TInput, Awaited<TOutput>>;
	inputValidator<TSchema extends SchemaLike>(
		validator: TSchema,
	): ValidatedClientFnBuilder<SchemaInput<TSchema>, SchemaOutput<TSchema>>;
	handler<TResult>(
		handler: () => MaybePromise<TResult>,
	): () => ServerFnResult<TResult>;
}

async function validateInput(
	validator: FunctionValidator<unknown, unknown> | SchemaLike,
	input: unknown,
): Promise<unknown> {
	if (typeof validator === "function") return validator(input);
	if (typeof validator.parseAsync === "function") {
		return validator.parseAsync(input);
	}
	if (typeof validator.parse === "function") return validator.parse(input);
	return input;
}

/**
 * Executes Waluna API handlers in the browser.
 *
 * Tauri ships only the static SPA, so TanStack Start server functions have no
 * production server route to call. Keeping the same builder shape lets the API
 * modules work in dev, browser, and the packaged desktop while calling the
 * integrated Rust backend directly.
 */
export function createServerFn(_options: {
	method: "GET" | "POST";
}): ClientFnBuilder {
	return {
		inputValidator(
			validator: FunctionValidator<unknown, unknown> | SchemaLike,
		) {
			return {
				handler(
					handler: (context: { data: unknown }) => MaybePromise<unknown>,
				) {
					return async (options: ServerFnOptions<unknown>) => {
						const data = await validateInput(validator, options.data);
						return handler({ data });
					};
				},
			};
		},
		handler(handler: () => MaybePromise<unknown>) {
			return async () => handler();
		},
	} as ClientFnBuilder;
}
