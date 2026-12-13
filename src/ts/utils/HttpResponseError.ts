export class HttpResponseError extends Error {
    constructor(readonly status: number, message: string = `HTTP_ERROR_${status}`) {
        super(message);
        this.name = "HttpResponseError";
    }
}
