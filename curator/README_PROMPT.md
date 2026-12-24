# India Explorer — Video Discovery Prompt & Editorial Rubric

Copy and paste the prompt below into Gemini (with YouTube / web search enabled) whenever you want a fresh batch of high-quality documentary and cultural videos to load into `curator/preview.html`.

---

## Copy-Paste Prompt

> Find **12 high-quality YouTube documentary or cultural videos** about **[INSERT REGION / STATE / CITY / TOPIC — e.g., "Kerala backwaters and cuisine" or "Chola temples in Tamil Nadu" or "General Indian history"]**.
>
> **Editorial Standard (Strictly Follow):**
> - **Prioritize:** Public broadcasters and reputable documentary/cultural channels — **NHK World**, **DW Documentary**, **ARTE**, **France 24 / France TV**, **BBC Reel**, **Sahapedia**, **Eater**, **Bon Appétit**, **National Geographic**, **Atlas Obscura**, **Smithsonian Channel**, **PBS**, **CNA Insider**, or well-produced Indian heritage/architecture/food historians.
> - **Exclude completely:**
>   - Foreign travel/reaction vlogs (*"First time in India"*, *"24 hours in…"*, *"Scammed in…"*).
>   - Clickbait street-food vlogs (*"INSANE street food"*, *"HYGIENE"*, *"BIGGEST thali"*).
>   - Silent 4K walking tours with no narration or cultural context.
> - **What makes a great pick:** Calm, respectful journalism; real local voices/chefs/historians; deep geographic, architectural, culinary, or historical storytelling; **8–45 minutes** (or tight 4–8 min BBC Reel / Great Big Story pieces).
> - **Verify every YouTube URL is real and active.** Never invent video IDs.
>
> **Output Format:** Return **only** a valid JSON array matching this exact schema (ready to paste directly into `curator/preview.html`):
> ```json
> [
>   {
>     "id": "11_CHAR_YOUTUBE_ID",
>     "title": "Exact Video Title",
>     "channel": "Channel Name",
>     "duration": "MM:SS",
>     "scope": "general | state | city | location",
>     "placeId": "india OR lowercase state/city id (e.g. maharashtra, mumbai, jaipur)",
>     "stateId": "optional parent state id if scope is city or location",
>     "locationLabel": "optional specific temple/town if outside a capital city",
>     "lat": 20.5519,
>     "lon": 75.7033,
>     "tags": ["history", "architecture"]
>   }
> ]
> ```
>
> **Allowed Tags:** `food`, `history`, `culture`, `architecture`, `neighborhood`, `religion`, `nature`, `railways`, `craft`, `music`.

---

## Quick Tips
- For non-capital temples, forts, or natural sites, include `lat`/`lon` and `locationLabel` so they are automatically ready for a future **Video Map** pin/thumbnail overlay.
- Paste the returned JSON straight into `curator/preview.html` (or paste raw YouTube URLs one per line), preview lazily, **Approve** / **Reject** / **Reject + Block Channel**, then click **Download Updated `videos.json`** and replace `/data/videos.json`.
