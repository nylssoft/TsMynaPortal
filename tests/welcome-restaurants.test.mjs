import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { access, readFile } from "node:fs/promises";

class Element {
    children = [];
    attributes = {};
    listeners = {};
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, handler) { this.listeners[name] = handler; }
}

const descendants = (node, predicate) =>
    [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => descendants(child, predicate))];

let server, GamesPage, WelcomePage, restaurants;
before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ GamesPage } = await server.ssrLoadModule("/src/ts/pages/GamesPage.ts"));
    ({ WelcomePage } = await server.ssrLoadModule("/src/ts/pages/WelcomePage.ts"));
    ({ restaurants } = await server.ssrLoadModule("/src/ts/pages/Restaurants.ts"));
    globalThis.document = { createElement: tag => new Element(tag) };
});
after(async () => { await server.close(); });

test("welcome carousel links restaurant images and names to their websites", async () => {
    const root = new Element("root");
    const context = { locale: { translate: key => key } };
    await new WelcomePage().renderAsync(root, context);

    const carousel = descendants(root, node => node.id === "restaurant-carousel")[0];
    assert.ok(carousel);
    const grid = descendants(root, node => node.attributes.class?.includes("welcome-features"))[0];
    assert.equal(grid.children.length, 6);
    const card = grid.children.at(-1).children[0];
    assert.equal(card.attributes.class, "card h-100");
    const body = card.children[0];
    assert.equal(body.attributes.class, "card-body");
    assert.equal(body.children[0].attributes.class, "h5");
    assert.equal(body.children[1], carousel);
    const slides = descendants(carousel, node => node.attributes.class?.split(" ").includes("carousel-item"));
    assert.equal(slides.length, restaurants.length);
    assert.equal(slides.filter(slide => slide.attributes.class.includes("active")).length, 1);
    assert.ok(slides[0].attributes.class.includes("active"));
    slides.forEach((slide, index) => {
        const [name, image, url] = restaurants[index];
        const link = slide.children[0];
        assert.equal(link.tag, "a");
        assert.equal(link.href, url);
        assert.equal(new URL(link.href).protocol, "https:");
        assert.equal(link.target, "_blank");
        assert.equal(link.rel, "noopener noreferrer");
        assert.equal(link.children[0].src, `images/restaurants/${image}`);
        assert.equal(link.children[0].alt, "");
        assert.equal(link.children[1].textContent, name);
    });

    const buttons = descendants(carousel, node => node.tag === "button");
    assert.deepEqual(buttons.map(button => button.attributes["data-bs-slide"]), ["prev", "next"]);
    assert.deepEqual(buttons.map(button => button.attributes["aria-label"]), ["RESTAURANT_PREVIOUS", "RESTAURANT_NEXT"]);
    assert.ok(buttons.every(button => button.attributes["data-bs-target"] === "#restaurant-carousel"));
    await Promise.all(restaurants.map(([, image]) =>
        access(new URL(`../src/public/images/restaurants/${image}`, import.meta.url))));
});

test("games carousel replaces the link list and uses independent controls and same-tab game links", async () => {
    const root = new Element("root");
    await new WelcomePage().renderAsync(root, { locale: { translate: key => `translated-${key}` } });
    const carousel = descendants(root, node => node.id === "games-carousel")[0];
    assert.ok(carousel);
    const grid = descendants(root, node => node.attributes.class?.includes("welcome-features"))[0];
    const body = grid.children[4].children[0].children[0];
    assert.equal(body.children.length, 2);
    assert.equal(body.children[1], carousel);
    const expected = [
        ["TETRIS_ARCADE", "tetris-arcade.png", "/tetrisarcade/"],
        ["TETRIS_CLASSIC", "tetris-classic.png", "/tetrisclassic/"],
        ["ARKANOID", "arkanoid.png", "/arkanoid/"],
        ["SKAT", "skat.png?v=2", "/skat/"],
        ["BACKGAMMON", "backgammon.png", "/backgammon/"],
        ["CHESS", "chess.png", "/chess/"],
        ["BOMBRUNNER", "bombrunner.png", "/bombrunner"]
    ];
    const slides = carousel.children[0].children;
    assert.equal(slides.length, expected.length);
    assert.equal(slides.filter(slide => slide.attributes.class.includes("active")).length, 1);
    slides.forEach((slide, index) => {
        const [name, image, url] = expected[index];
        const link = slide.children[0];
        assert.equal(link.tag, "a");
        assert.equal(link.href, url);
        assert.equal(link.target, undefined);
        assert.equal(link.children[0].src, `images/games/${image}`);
        assert.equal(link.children[1].textContent, `translated-GAMES_${name}`);
    });

    const buttons = descendants(carousel, node => node.tag === "button");
    assert.deepEqual(buttons.map(button => button.attributes["data-bs-slide"]), ["prev", "next"]);
    assert.deepEqual(buttons.map(button => button.attributes["aria-label"]), ["translated-GAME_PREVIOUS", "translated-GAME_NEXT"]);
    assert.ok(buttons.every(button => button.attributes["data-bs-target"] === "#games-carousel"));
});

test("photos carousel includes the three About-page destinations and isolates external navigation", async () => {
    const root = new Element("root");
    await new WelcomePage().renderAsync(root, { locale: { translate: key => `translated-${key}` } });
    const carousel = descendants(root, node => node.id === "photos-carousel")[0];
    assert.ok(carousel);
    const grid = descendants(root, node => node.attributes.class?.includes("welcome-features"))[0];
    const body = grid.children[3].children[0].children[0];
    assert.equal(body.children.length, 2);
    assert.equal(body.children[1], carousel);
    const expected = [
        ["WELCOME_PHOTOS_SLIDESHOW", "bildergalerie-carousel", "/slideshow/"],
        ["WELCOME_PHOTOS_PHOTOFRAME", "bilderrahmen-carousel", "/photoframe/"],
        ["CAROUSEL_TITLE_PAINTER", "baerbel-carousel", "https://www.baerbel-jentz.de"]
    ];
    const slides = carousel.children[0].children;
    assert.equal(slides.length, 3);
    assert.equal(slides.filter(slide => slide.attributes.class.includes("active")).length, 1);
    slides.forEach((slide, index) => {
        const [label, image, url] = expected[index];
        const link = slide.children[0];
        assert.equal(link.tag, "a");
        assert.equal(link.href, url);
        assert.equal(link.children[0].src, `images/photos/${image}.png`);
        assert.equal(link.children[1].textContent, `translated-${label}`);
        assert.equal(link.target, index === 2 ? "_blank" : undefined);
        assert.equal(link.rel, index === 2 ? "noopener noreferrer" : undefined);
    });
    const buttons = descendants(carousel, node => node.tag === "button");
    assert.deepEqual(buttons.map(button => button.attributes["data-bs-slide"]), ["prev", "next"]);
    assert.deepEqual(buttons.map(button => button.attributes["aria-label"]), ["translated-PHOTO_PREVIOUS", "translated-PHOTO_NEXT"]);
    assert.ok(buttons.every(button => button.attributes["data-bs-target"] === "#photos-carousel"));
});

test("game and photo carousel images are bundled at a uniform 320 by 200 pixels", async () => {
    const root = new Element("root");
    await new WelcomePage().renderAsync(root, { locale: { translate: key => key } });
    const images = descendants(root, node => node.tag === "img" && /^images\/(games|photos)\//.test(node.src));
    assert.equal(images.length, 10);
    await Promise.all(images.map(async image => {
        const path = new URL(`../src/public/${image.src}`, import.meta.url);
        path.search = "";
        const bytes = await readFile(path);
        assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", image.src);
        assert.equal(bytes.readUInt32BE(16), 320, image.src);
        assert.equal(bytes.readUInt32BE(20), 200, image.src);
    }));
});

test("Games page uses the bundled carousel screenshots and links each game", async () => {
    const root = new Element("root");
    const previousWindow = globalThis.window;
    globalThis.window = { location: { href: "" } };
    try {
        await new GamesPage().renderAsync(root, {
            locale: { translate: key => key === "GAMES_BOMBRUNNER" ? "Bomb Runner" : key },
            authenticationClient: { isLoggedIn: () => false }
        });
        const expected = [
            ["arkanoid.png", "/arkanoid/"],
            ["backgammon.png", "/backgammon/"],
            ["chess.png", "/chess/"],
            ["skat.png?v=2", "/skat/"],
            ["tetris-arcade.png", "/tetrisarcade/"],
            ["tetris-classic.png", "/tetrisclassic/"],
            ["bombrunner.png", "/bombrunner"]
        ];
        const columns = root.children[0].children;
        assert.equal(columns.length, expected.length);
        columns.forEach((column, index) => {
            const [imageName, url] = expected[index];
            const image = column.children[0].children[0];
            assert.equal(image.src, `images/games/${imageName}`);
            image.listeners.click();
            assert.equal(globalThis.window.location.href, url);
        });
    } finally {
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
    }
});
