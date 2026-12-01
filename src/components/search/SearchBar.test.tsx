import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SearchBar } from "./SearchBar";
import { useThreadStore } from "@/stores/threadStore";
import { removeSearchHistoryEntry } from "@/services/search/searchHistory";

vi.mock("@/services/search/searchHistory", () => ({
  getSearchHistory: vi.fn(async () => [{ query: "from:boss", lastUsedAt: 1 }]),
  recordSearch: vi.fn(async () => {}),
  removeSearchHistoryEntry: vi.fn(async () => {}),
  clearSearchHistory: vi.fn(async () => {}),
}));

function typeInto(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
  input.setSelectionRange(value.length, value.length);
  // Trigger a caret-move refresh with the final caret position.
  fireEvent.keyUp(input, { key: "End" });
}

describe("SearchBar suggestions", () => {
  beforeEach(() => {
    useThreadStore.setState({
      searchQuery: "",
      searchActive: false,
      searchLoading: false,
      searchTotal: 0,
      searchResults: [],
      searchThreadIds: null,
    });
  });

  it("lists operators when the empty input is focused", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getByText("from:")).toBeInTheDocument();
    expect(screen.getByText("label:")).toBeInTheDocument();
  });

  it("filters operator suggestions by the typed prefix", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    typeInto(input, "fr");
    expect(screen.getByText("from:")).toBeInTheDocument();
    expect(screen.queryByText("label:")).not.toBeInTheDocument();
  });

  it("inserts the selected operator with Enter", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    typeInto(input, "sub");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("subject:");
    expect(useThreadStore.getState().searchQuery).toBe("subject:");
  });

  it("navigates value options with arrow keys", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    typeInto(input, "is:");
    expect(screen.getAllByRole("option")).toHaveLength(3);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("is:read ");
  });

  it("does not suggest for plain free text", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    typeInto(input, "budget");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes on an outside click", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("shows recent searches when the empty input is focused", async () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.focus();
    expect(await screen.findByText("from:boss")).toBeInTheDocument();
    expect(screen.getByText("Recent searches")).toBeInTheDocument();
  });

  it("restores a recent search on click", async () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.focus();
    const item = await screen.findByText("from:boss");
    fireEvent.click(item);
    expect(input.value).toBe("from:boss");
    expect(useThreadStore.getState().searchQuery).toBe("from:boss");
  });

  it("removes a single recent search without applying it", async () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.focus();
    await screen.findByText("from:boss");

    fireEvent.click(screen.getByRole("button", { name: "Remove from history" }));

    await waitFor(() => expect(removeSearchHistoryEntry).toHaveBeenCalledWith("from:boss"));
    await waitFor(() => expect(screen.queryByText("from:boss")).not.toBeInTheDocument());
    // Removing a history entry must not put it into the search box.
    expect(input.value).toBe("");
    expect(screen.getByText("from:")).toBeInTheDocument();
  });

  it("completes a mistyped operator", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    typeInto(input, "frm");
    expect(screen.getByText("from:")).toBeInTheDocument();
  });

  it("keeps ordinary words as free text", () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    fireEvent.focus(input);
    typeInto(input, "form");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("clears the history from the dropdown", async () => {
    render(<SearchBar />);
    const input = screen.getByRole("combobox") as HTMLInputElement;
    input.focus();
    const clearButton = await screen.findByText("Clear history");
    fireEvent.click(clearButton);
    await waitFor(() => expect(screen.queryByText("from:boss")).not.toBeInTheDocument());
    expect(screen.getByText("from:")).toBeInTheDocument();
  });
});