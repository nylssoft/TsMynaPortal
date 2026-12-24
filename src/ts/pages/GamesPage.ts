import { Controls } from "../utils/Controls";
import { FetchHelper } from "../utils/FetchHelper";
import { PageContext, Page } from "../PageContext";
import { PageType } from "../TypeDefinitions";

export class GamesPage implements Page {

    pageType: PageType = "GAMES";

    async renderAsync(parent: HTMLElement, pageContext: PageContext): Promise<void> {
        const row: HTMLDivElement = Controls.createDiv(parent, "row");
        const col1: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col1, pageContext, "images/games/arkanoid.png?v=2", "GAMES_ARKANOID", "/arkanoid/");
        const col2: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col2, pageContext, "images/games/backgammon.png", "GAMES_BACKGAMMON", "/backgammon/");
        const col3: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col3, pageContext, "images/games/chess.png?v=2", "GAMES_CHESS", "/chess/");
        const col4: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col4, pageContext, "images/games/skat.png?v=3", "GAMES_SKAT", "/skat/");
        const col5: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col5, pageContext, "images/games/tetris-arcade.png?v=2", "GAMES_TETRIS_ARCADE", "/tetrisarcade/");
        const col6: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col6, pageContext, "images/games/tetris-classic.png?v=2", "GAMES_TETRIS_CLASSIC", "/tetrisclassic/");
        const col7: HTMLDivElement = Controls.createDiv(row, "col-6 col-sm-4 col-lg-2");
        this.createGamesCard(col7, pageContext, "images/games/bombrunner.png", "GAMES_BOMBRUNNER", "/bombrunner");

        const auth = pageContext.authenticationClient;
        if (!auth.isLoggedIn()) return;
        const token = auth.getToken();
        if (!token) return;
        const alerts = Controls.createDiv(parent, "mt-3");
        try {
            auth.resetUserInfo();
            const user = await auth.getUserInfoAsync();
            if (!auth.isLoggedIn() || auth.getToken() !== token || !user.roles.includes("skatadmin")) return;
            const section = Controls.createElement(parent, "section", "mt-3");
            Controls.createHeading(section, 2, "h5", pageContext.locale.translate("SKAT_EXPORT_TITLE"));
            Controls.createParagraph(section, "small text-body-secondary", pageContext.locale.translate("SKAT_EXPORT_WARNING"));
            const button = Controls.createButton(section, "button", pageContext.locale.translate("SKAT_EXPORT_DOWNLOAD"), "btn btn-outline-primary", "skat-export-id");
            const status = Controls.createDiv(section, "small mt-2");
            status.setAttribute("role", "status");
            button.addEventListener("click", async () => {
                if (button.disabled) return;
                button.disabled = true;
                Controls.removeAllChildren(alerts);
                status.textContent = pageContext.locale.translate("SKAT_EXPORT_PREPARING");
                try {
                    if (!auth.isLoggedIn() || auth.getToken() !== token) throw new Error("ERROR_INVALID_TOKEN");
                    const response = await FetchHelper.fetchAsync("/api/skat/gamehistories/export", { headers: { token } });
                    const contentType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
                    if (contentType !== "application/json") throw new Error("ERROR_EXPORT_RESPONSE");
                    const blob = await response.blob();
                    const text = await blob.text();
                    let data: unknown;
                    try {
                        data = JSON.parse(text);
                    } catch (error: unknown) {
                        if (error instanceof SyntaxError) throw new Error("ERROR_EXPORT_RESPONSE");
                        throw error;
                    }
                    if (!Array.isArray(data)) throw new Error("ERROR_EXPORT_RESPONSE");
                    if (!auth.isLoggedIn() || auth.getToken() !== token) throw new Error("ERROR_INVALID_TOKEN");
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "skat-game-histories.json";
                    link.style.display = "none";
                    document.body.appendChild(link);
                    try {
                        link.click();
                    } finally {
                        document.body.removeChild(link);
                        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                    }
                    status.textContent = pageContext.locale.translate("SKAT_EXPORT_STARTED");
                } catch (error: unknown) {
                    status.textContent = "";
                    Controls.createAlert(alerts, pageContext.locale.translateError(error));
                } finally {
                    button.disabled = false;
                }
            });
        } catch (error: unknown) {
            Controls.createAlert(alerts, pageContext.locale.translateError(error));
        }
    }

    private createGamesCard(parent: HTMLDivElement, pageContext: PageContext, image: string, cardTitle: string, btnUrl: string) {
        cardTitle = pageContext.locale.translate(cardTitle);
        const card: HTMLDivElement = Controls.createDiv(parent, "card mt-2 mb-2");
        const img: HTMLImageElement = Controls.createElement(card, "img", "card-img-top") as HTMLImageElement;
        img.src = image;
        img.alt = cardTitle;
        img.title = cardTitle;
        img.setAttribute("role", "button");
        img.addEventListener("click", () => window.location.href = btnUrl);
        const body: HTMLDivElement = Controls.createDiv(card, "card-body");
        Controls.createParagraph(body, "card-title", cardTitle);
    }
}
