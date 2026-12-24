import { ShowLoginPageAction } from "../actions/ShowLoginPageAction";
import { ShowRegisterPageAction } from "../actions/ShowRegisterPageAction";
import type { Page, PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";
import { restaurants } from "./Restaurants";

export class WelcomePage implements Page {
    readonly pageType = "WELCOME";

    async renderAsync(parent: HTMLElement, context: PageContext): Promise<void> {
        const { locale } = context;
        const main = Controls.createElement(parent, "main", "py-3 py-md-4");
        Controls.createDiv(main, undefined, undefined, "alertdiv-id");

        const intro = Controls.createElement(main, "section", "bg-body-tertiary rounded-3 p-3 p-md-5 mb-4");
        Controls.createHeading(intro, 1, "display-5 fw-semibold", locale.translate("WELCOME_TITLE"));
        Controls.createParagraph(intro, "lead mb-4", locale.translate("WELCOME_INTRO"));
        const actions = Controls.createDiv(intro, "d-flex flex-wrap gap-2");
        const signIn = Controls.createButton(actions, "button", locale.translate("WELCOME_SIGN_IN"), "btn btn-primary");
        const requestAccount = Controls.createButton(actions, "button", locale.translate("WELCOME_REQUEST_ACCOUNT"), "btn btn-outline-secondary");
        const loginAction = new ShowLoginPageAction();
        const registerAction = new ShowRegisterPageAction();
        signIn.addEventListener("click", async event => loginAction.runAsync(event, context));
        requestAccount.addEventListener("click", async event => registerAction.runAsync(event, context));
        Controls.createParagraph(intro, "small text-body-secondary mt-3 mb-0", locale.translate("WELCOME_APPROVAL"));

        const features = Controls.createDiv(main, "welcome-features d-grid gap-3");
        for (const feature of ["ORGANIZE", "PLAN", "BACKUP", "PHOTOS", "GAMES"]) {
            const column = Controls.createDiv(features, "col");
            const card = Controls.createElement(column, "section", "card h-100");
            const body = Controls.createDiv(card, "card-body");
            Controls.createHeading(body, 2, "h5", locale.translate(`WELCOME_${feature}_TITLE`));
            if (feature !== "GAMES" && feature !== "PHOTOS") {
                Controls.createParagraph(body, feature === "BACKUP" ? "" : "mb-0", locale.translate(`WELCOME_${feature}_TEXT`));
            }
            if (feature === "BACKUP") {
                Controls.createAnchor(body, "password-backup.html", locale.translate("PASSWORD_BACKUP_OPEN"), "card-link");
            } else if (feature === "PHOTOS") {
                this.createCarousel(body, context, "photos-carousel", [
                    [locale.translate("WELCOME_PHOTOS_SLIDESHOW"), "images/photos/bildergalerie-carousel.png", "/slideshow/"],
                    [locale.translate("WELCOME_PHOTOS_PHOTOFRAME"), "images/photos/bilderrahmen-carousel.png", "/photoframe/"],
                    [locale.translate("CAROUSEL_TITLE_PAINTER"), "images/photos/baerbel-carousel.png", "https://www.baerbel-jentz.de"]
                ], "PHOTO");
            } else if (feature === "GAMES") {
                const games = [
                    ["GAMES_TETRIS_ARCADE", "tetris-arcade.png?v=2", "/tetrisarcade/"],
                    ["GAMES_TETRIS_CLASSIC", "tetris-classic.png?v=2", "/tetrisclassic/"],
                    ["GAMES_ARKANOID", "arkanoid.png?v=2", "/arkanoid/"],
                    ["GAMES_SKAT", "skat.png?v=3", "/skat/"],
                    ["GAMES_BACKGAMMON", "backgammon.png", "/backgammon/"],
                    ["GAMES_CHESS", "chess.png?v=2", "/chess/"],
                    ["GAMES_BOMBRUNNER", "bombrunner.png", "/bombrunner"]
                ];
                this.createCarousel(body, context, "games-carousel",
                    games.map(([name, image, url]) => [locale.translate(name), `images/games/${image}`, url]),
                    "GAME");
            }
        }
        const restaurantColumn = Controls.createDiv(features, "col");
        const restaurantCard = Controls.createElement(restaurantColumn, "section", "card h-100");
        const restaurantBody = Controls.createDiv(restaurantCard, "card-body");
        Controls.createHeading(restaurantBody, 2, "h5", locale.translate("CAROUSEL_TITLE_RESTAURANTS"));
        this.createCarousel(restaurantBody, context, "restaurant-carousel",
            restaurants.map(([name, image, url]) => [name, `images/restaurants/${image}`, url]),
            "RESTAURANT");
        Controls.createAnchor(main, "manual.html", locale.translate("USER_MANUAL"), "btn btn-outline-secondary mt-4");
    }

    private createCarousel(parent: HTMLElement, context: PageContext, id: string,
        entries: readonly (readonly [string, string, string])[], kind: "GAME" | "RESTAURANT" | "PHOTO"): void {
        const carousel = Controls.createDiv(parent, "carousel slide welcome-carousel", undefined, id);
        const inner = Controls.createDiv(carousel, "carousel-inner");
        entries.forEach(([name, image, url], index) => {
            const item = Controls.createDiv(inner, index === 0 ? "carousel-item active" : "carousel-item");
            const link = Controls.createAnchor(item, url, "", "welcome-carousel-link");
            if (url.startsWith("https://")) {
                link.target = "_blank";
                link.rel = "noopener noreferrer";
            }
            const img = document.createElement("img");
            img.src = image;
            img.alt = "";
            img.loading = index === 0 ? "eager" : "lazy";
            link.appendChild(img);
            Controls.createDiv(link, "welcome-carousel-caption", name);
        });
        for (const direction of ["prev", "next"] as const) {
            const label = context.locale.translate(`${kind}_${direction === "prev" ? "PREVIOUS" : "NEXT"}`);
            const button = Controls.createButton(carousel, "button", "", `carousel-control-${direction}`);
            button.setAttribute("data-bs-target", `#${id}`);
            button.setAttribute("data-bs-slide", direction);
            button.setAttribute("aria-label", label);
            Controls.createSpan(button, `carousel-control-${direction}-icon`).setAttribute("aria-hidden", "true");
        }
    }
}
