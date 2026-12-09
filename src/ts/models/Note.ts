import { NoteResult } from "../TypeDefinitions";
import { UserPreferences } from "../utils/UserPreferences";

export class Note {
    constructor(private readonly preferences: UserPreferences) {}

    // filter
    filter: string = "";
    sortBy: "name" | "modified" = "name";
    sortOrder: "ascending" | "descending" = "ascending";
    // selected note in note detail page
    result: NoteResult | null = null;
    // flag for edit mode
    edit: boolean = false;
    // flag whether the note has changed
    changed: boolean = false;

    resetPreferences(): void {
        this.sortBy = this.preferences.get("notes-sort-by") === "modified" ? "modified" : "name";
        this.sortOrder = this.preferences.get("notes-sort-order") === "descending" ? "descending" : "ascending";
    }
}