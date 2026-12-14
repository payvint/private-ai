/**
 * The one check for a URL that carries private text: it must answer from this Mac (ADR 10). The gateway's ollama client,
 * the local queue's upstream and pi's model file all use it.
 */
const ON_THIS_MAC = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/[^\s]*)?$/;

export function assertOnThisMac(url: string): void {
	if (!ON_THIS_MAC.test(url)) throw new Error("the local model must answer from this Mac");
}
