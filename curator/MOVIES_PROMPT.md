# India Explorer — Movies Catalog Discovery & Refresh Prompt

Use the prompt below to periodically pull new Indian or India-set movies, refresh US vs. India streaming availability (especially **Amazon Prime US** vs **Amazon Prime IN**), and fill states with few movies.

---

## Copy-Paste Prompt (Update / Discover Batch)

> Find **12 acclaimed Indian or India-set feature films** released in the last 20 years (prioritizing **[INSERT: "recent theatrical releases (2024–2026)" OR "films set primarily in <STATE NAME>"]**).
>
> **Requirements:**
> - **Verify current streaming availability separately** for **United States (`us`)** and **India (`in`)**.
> - Allowed platform labels: `"New Theatre Release"`, `"Netflix"`, `"Amazon Prime US"`, `"Amazon Prime IN"`, `"Apple"`, `"HBO / Max"`, `"YouTube"`, `"Unknown"`.
> - Include accurate `lat`/`lon` for the primary city or rural region where the story takes place.
> - Return **only** a valid JSON array matching this exact schema:
>
> ```json
> [
>   {
>     "id": "the-lunchbox-2013",
>     "title": "The Lunchbox",
>     "year": 2013,
>     "language": "Hindi",
>     "rating": "7.8/10",
>     "actors": ["Irrfan Khan", "Nimrat Kaur", "Nawazuddin Siddiqui"],
>     "genres": ["Drama", "Romance"],
>     "stateId": "maharashtra",
>     "cityId": "mumbai",
>     "locationLabel": "Mumbai",
>     "lat": 19.0550,
>     "lon": 72.8650,
>     "description": "One-sentence summary of the film and its sense of place.",
>     "wikipedia": "https://en.wikipedia.org/wiki/The_Lunchbox",
>     "platforms": {
>       "us": ["Amazon Prime US"],
>       "in": ["Amazon Prime IN"]
>     }
>   }
> ]
> ```
>
> *(When updating existing films' streaming platforms, return only the updated objects with matching `id` values so they can be merged straight into `data/movies.json`.)*
