import '../css/styles.scss'
import { App } from "./App";
import { Pwa } from "./Pwa";

void Pwa.registerAsync();
try {
    await App.getInstance().runAsync();
} catch (error: unknown) {
    if (!(error instanceof TypeError)) throw error;
    console.error("Portal startup failed because the API is unavailable:", error);
    window.location.replace(new URL("offline.html", document.baseURI).href);
}
