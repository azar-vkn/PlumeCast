# PlumeCast

**See where chimney smoke will land in Tamil Nadu over the next two days.**

Enter a chimney's height, width, smoke temperature, speed and emissions. PlumeCast
uses the hourly forecast to show where the smoke comes down, the best hours for
smoky work, which schools and hospitals may need a warning, and whether the chimney
is tall enough.

```bash
npm install
npm run dev   # opens at http://localhost:4173/ (the map is at /map.html)
```

On Windows you can double-click `start.bat` instead. In bash, run `./start.sh`.

No API keys needed. Method, data sources and limits: **[docs/PLUMECAST.md](docs/PLUMECAST.md)**.

## What it answers

- **Where it goes:** the smoke path hour by hour, with the highest spot and the national limit.
- **Best time:** the best three hours for smoky work in the next 24.
- **Warnings:** schools, hospitals and housing areas that may get heavy smoke.
- **Chimney height:** your height against the CPCB guideline.
- **Find source:** which chimney is most likely behind bad air at a spot.

The example chimneys are made up. PlumeCast is a screening tool: it has not yet been
compared with EPA AERMOD or with CPCB station readings.

## Commands

```bash
npm run dev      # run locally
npm test         # run the tests
npm run build    # production files in dist/
```

## Credits

Built on [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view) by Bilawal Sidhu,
by way of AgriEye. Code is under the [MIT License](LICENSE). Weather, map and boundary data
keep their own licences, listed in [docs/PLUMECAST.md](docs/PLUMECAST.md#data).

## Team

Built by **Esriel** (https://esriel.com) — Azar & Selvin.
Contact: contact@esriel.com
