import { Option } from "effect";
import { HttpServerRequest } from "effect/http";

/** The start of the website's own address, as whoever asks knows it. */
export const originOf = (request: HttpServerRequest.HttpServerRequest): string =>
  HttpServerRequest.toURL(request).pipe(
    Option.map(({ origin }) => origin),
    Option.getOrElse(() => "")
  );
