<div align="center">

<a href="https://chungjung-d.github.io/blood-map/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="blood-map" height="84">
  </picture>
</a>

### GPU가 있든 없든 그려지는 지도

[Blood](https://github.com/anomalyco/blood) 언어로 처음부터 새로 짠 [MapLibre 스타일](https://maplibre.org/maplibre-style-spec/) 지도 렌더러

[![Release](https://img.shields.io/github/v/release/chungjung-d/blood-map?style=flat-square&color=c4162c&labelColor=2a2022)](https://github.com/chungjung-d/blood-map/releases)
[![Check](https://img.shields.io/github/actions/workflow/status/chungjung-d/blood-map/check.yml?branch=main&style=flat-square&label=check&labelColor=2a2022)](https://github.com/chungjung-d/blood-map/actions/workflows/check.yml)
[![License](https://img.shields.io/badge/license-MIT-5592cf?style=flat-square&labelColor=2a2022)](LICENSE)

**[지도 열기](https://chungjung-d.github.io/blood-map/map/)** ·
[예제](https://chungjung-d.github.io/blood-map/examples/) ·
[소개 페이지](https://chungjung-d.github.io/blood-map/) ·
[설치](#설치) ·
[속도](#속도) ·
[어디까지 되나](#어디까지-되나) ·
[English](README.md)

</div>

<a href="https://chungjung-d.github.io/blood-map/intro.mp4"><img src="docs/intro.webp" alt="GPU로 돌다가 GPU 없이 도는 서울, 이어서 뉴욕, 마터호른, 건물 10만 개" width="100%"></a>

애플 M5 Pro의 Chrome에서 실제로 돌아가는 모습을 녹화했습니다. **[소리와 함께 전체 보기](https://chungjung-d.github.io/blood-map/intro.mp4)** (44초, 영어)

- **MapLibre 스타일을 그대로 씁니다.** 모든 레이어 종류와 표현식, 지형, 지구본, 하늘, 모든 문자를 지원합니다.
- **GPU로도 CPU로도 그립니다.** 웹 페이지와 폰 앱, 창에서는 GPU가 있으면 GPU로 그리고, 나머지는 스레드 여러 개가 나눠
  그립니다. [소개 페이지](https://chungjung-d.github.io/blood-map/)에서 GPU를 직접 꺼 볼 수 있습니다.
- **여러 곳에서 돕니다.** 웹 페이지, macOS, Linux, Windows의 창과 그림 파일, 아이폰과 안드로이드 앱에서 쓸 수 있습니다.
- **모두 직접 만들었습니다.** MapLibre를 쓰거나 감싸거나 옮긴 것이 아닙니다. 타일 해석, 표현식, 라벨 배치, 지형, 지구본,
  래스터라이저가 모두 이 저장소에 있습니다.

이 엔진으로 만든 것: [blood-mapshot](https://github.com/chungjung-d/blood-mapshot). 주소로 요청하면 지도를 그림으로 돌려주는 서버이고, CPU만으로 돕니다.

> [!WARNING]
> 아직 초기 단계입니다. Blood 언어 자체도 프리알파라 호환성 없이 바뀝니다. 컴파일러 버전은
> `workspace.blood`에 0.0.30으로 고정해 두었습니다.

<a href="https://chungjung-d.github.io/blood-map/map/"><img src="docs/styles.jpg" alt="여섯 가지 스타일로 나눠 그린 맨해튼" width="100%"></a>

<table>
  <tr>
    <td width="50%"><img src="docs/seoul.jpg" alt="기울여 본 서울과 건물들"></td>
    <td width="50%"><img src="docs/terrain.jpg" alt="마터호른과 지평선의 토리노"></td>
  </tr>
  <tr>
    <td align="center">건물과 라벨</td>
    <td align="center">지형, 하늘, 안개</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/globe.jpg" alt="대기가 있는 지구본"></td>
    <td width="50%"><img src="docs/cairo.jpg" alt="아랍어 라벨이 있는 카이로"></td>
  </tr>
  <tr>
    <td align="center">대기가 있는 지구본</td>
    <td align="center">모든 문자</td>
  </tr>
</table>

## 설치

### 웹 페이지

```sh
npm install https://github.com/chungjung-d/blood-map/releases/download/v0.7.0/blood-map-web.tgz
```

```js
import { BloodMap } from 'blood-map'

const map = new BloodMap(document.querySelector('#map'), {
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [126.978, 37.5665],
  zoom: 14,
})
```

설치하지 않고 시험해 보려면 `'https://chungjung.is-an.ai/blood-map/blood-map.mjs'`에서 바로 불러오면 됩니다. 항상 최신
버전입니다.

[예제 13개](https://chungjung-d.github.io/blood-map/examples/)는 그대로 복사해 쓸 수 있는 페이지입니다.

<table>
  <tr>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#train"><img src="site/examples/train.webp" alt="마터호른을 배경으로 고르너그라트에 오르는 철도"></a></td>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#sun"><img src="site/examples/sun.webp" alt="센트럴 파크에 드리운 미드타운의 그림자"></a></td>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#bikes"><img src="site/examples/bikes.webp" alt="파리 대여소마다 남은 자전거 수"></a></td>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#quakes"><img src="site/examples/quakes.webp" alt="지구본 위에 그린 최근 7일간의 지진"></a></td>
  </tr>
</table>

타입이 들어 있고, Vite와 webpack에서 그대로 묶입니다. 지도를 바꾸는 법, 이벤트, Content Security Policy에 허용할 것은
[패키지 README](programs/embed/web#readme)(영어)에 있습니다.

### 명령줄

[mise](https://mise.jdx.dev)로 설치합니다. macOS(Apple Silicon), Linux(x64, arm64), Windows(x64)에서 됩니다.

```sh
mise use -g github:chungjung-d/blood-map@0.7.0
```

```sh
# 그림 한 장
blood-map --center 126.978,37.5665 -z 15 --pitch 60 -o seoul.png

# 창. 드래그로 이동, 스크롤로 확대, 오른쪽 드래그로 회전과 기울이기, 클릭하면 그 자리에 있는 것을 보여 줍니다.
# 키: + - 확대/축소, N 북쪽, T 기울이기, G 지구본, 화살표 이동
blood-map-window --center 2.35,48.86 -z 14 --pitch 60
blood-map-window --globe -z 2
blood-map-window --markers 1000000 -z 11
blood-map-window --cpu                       # GPU 없이
```

같은 파일을 [릴리스](https://github.com/chungjung-d/blood-map/releases)에서 바로 받을 수도 있습니다. Linux는 Ubuntu 22.04만큼
새것이어야 하고(glibc가 그림은 2.34, 창은 2.35 이상), x64에서는 AVX2가 되는 프로세서가 필요합니다. Linux에서 창을 띄우려면
Wayland나 X11, 그리고 Vulkan 드라이버도 있어야 합니다. 그림을 그리는 데에는 필요 없습니다.

`--style`을 주지 않으면 [OpenFreeMap](https://openfreemap.org)의 Liberty 스타일을 씁니다. MapLibre 스타일이면 주소든
파일이든 되고, 직접 띄운 타일 서버(`--style http://localhost:3000/…`)도 됩니다. 받은 파일은 `~/.cache/bloodmap`에 두고,
`BLOODMAP_CACHE`로 바꿀 수 있습니다.

### Blood 프로그램

```sh
blood pkg add github:chungjung-d/blood-map@v0.7.0 --name bloodmap --caps Fs,Scheduler
blood pkg add image
```

```rust
let engine = bloodmap.host.Engine.open("style.json")?
let camera = bloodmap.scene.Camera { lng: 126.978, lat: 37.5665, zoom: 14.0, pitch: 45.0, width: 800, height: 600, scale: 2.0 }
std.sys.Fs.write("map.png", bloodmap.host.png(engine.render(camera))?)?
```

### Python에서

서버나 노트북에서 GPU 없이 지도 그림을 그립니다. 릴리스마다 macOS(Apple Silicon), Linux(x64, arm64, glibc 2.28 이상),
Windows(x64)용 wheel이 있습니다. 아래는 Linux x64용이고, 나머지는 끝이 `manylinux_2_28_aarch64`, `macosx_15_0_arm64`,
`win_amd64`입니다.

```sh
pip install https://github.com/chungjung-d/blood-map/releases/download/v0.7.0/blood_map_renderer-0.7.0-py3-none-manylinux_2_28_x86_64.whl
```

```python
import blood_map

map = blood_map.Map("https://tiles.openfreemap.org/styles/liberty", center=(126.978, 37.5665), zoom=14, pitch=45)
map.render().save("seoul.png")
```

내 데이터 얹기, 한 지점에 무엇이 있는지 묻기, 키와 캐시, 서버에서 쓰는 법은 [docs/python.md](docs/python.md)(영어)에 있습니다.

### Go에서

Go에서도 똑같이 됩니다. 그림은 `image.Image`로 나오고 `context`와 직접 만든 `http.Client`를 넘길 수 있습니다. 모듈이 아래
라이브러리를 부르므로 라이브러리는 따로 받아야 합니다.

```go
m, err := bloodmap.Open(ctx, "https://tiles.openfreemap.org/styles/liberty", bloodmap.Options{Width: 800, Height: 600})
```

쓰는 법은 [docs/go.md](docs/go.md)(영어)에 있습니다.

### 다른 언어에서

같은 릴리스에 `libbloodmap` 라이브러리도 들어 있어서, C를 부를 수 있는 언어라면 어디서든 쓸 수 있습니다. 쓰는 법은
[docs/library.md](docs/library.md)(영어)에 있습니다.

### 소스에서 빌드

```sh
mise install                                # mise.toml에 적힌 버전의 컴파일러와 Node
blood run --release bloodmap.app.main       # 창
blood run --release bloodmap.render.main    # 그림 한 장
```

mise를 쓰지 않는다면 [Blood README](https://github.com/anomalyco/blood#get-started)를 보고 컴파일러를 설치합니다. Linux에서
창을 빌드할 때는 [라이브러리 몇 가지](https://github.com/anomalyco/blood/tree/main/pkg/ui#readme)도 있어야 합니다. Ubuntu라면
[이 파일](.github/actions/window/action.yml)에 적힌 대로 설치하면 됩니다.

## 속도

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/speed-dark.svg">
  <img src="docs/speed-light.svg" alt="서울 지도 세 장을 한 장씩 그리는 데 걸린 밀리초. 시내: blood-map 17.4, MapLibre Native 65.2, MapLibre GL JS 182. 거리: 28.2, 106, 231. 기울인 3D 건물: 56.3, 204, 327." width="860">
</picture>

*GPU가 없는 서버, AMD EPYC 9V74의 CPU 4개, 2400x1600 픽셀. 한 장에 걸린 밀리초이고 짧을수록 빠릅니다. 셋 다 같은
스타일, 데이터, 시점을 그렸습니다.*

지도를 보여 주는 곳에 늘 GPU가 있지는 않습니다. 서버, 컨테이너, 가상 머신에는 없을 때가 많고, 브라우저에서 꺼져 있기도
합니다. MapLibre의 렌더러는 GPU용이라 그런 곳에서는 CPU가 GPU를 흉내 내야 합니다. blood-map은 처음부터 CPU로 그리도록
만들었고, 속도 개선도 CPU에 가장 많이 들였습니다.

- **CPU 1개**로 위의 지도를 그리면 MapLibre Native보다 3.1~3.3배 빠릅니다.
- **첫 그림**은 CPU 4개에서 스타일을 읽기 시작한 뒤 34~96ms 만에 나옵니다. MapLibre Native는 243~429ms 걸립니다.
- **준비할 것이 없습니다.** 그래픽 드라이버도 가상 화면도 필요 없습니다.

창이나 웹 페이지에서 움직이는 지도에 쓸 수 있고, 서버에서 지도 그림을 미리 만드는 용도로도 쓸 수 있습니다. GPU가 있으면
웹 페이지에서는 GL JS가 더 빠르고, 건물 10만 개에서는 3.2배 빠릅니다. 그림마다 이름을 모두 새로 배치하게 하면 이 지도들에서는
둘이 비슷합니다. 그 수치와 측정 방법, 한계는 [docs/benchmarks.md](docs/benchmarks.md)(영어)에 있습니다.

<details>
<summary><b>다른 지도와 더 많은 데이터</b></summary>

<br>

같은 서버에서 한 장을 그리는 시간(ms)입니다.

| 지도 | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| 서울 시내 | 17.4 | 65.2 | 182 |
| 서울 거리 | 28.2 | 106 | 231 |
| 서울 3D 건물 | 56.3 | 204 | 327 |
| 원 1만 개 | 9.6 | 58.6 | 133 |
| 건물 1만 동 | 29.1 | 90.7 | 166 |
| 건물 10만 동 | 66.9 | 172 | 271 |

더 많은 데이터를 Apple M5 Pro의 CPU(15코어)로 같은 크기로 그린 시간입니다. 단위는 밀리초입니다.

| 만든 데이터 | 100,000개 | 1,000,000개 |
|---|---|---|
| 원 | 5.0 | 23.7 |
| 색, 크기, 투명도가 데이터에 따라 다른 원 | 8.6 | 86.0 |
| 서로 자리를 비키는 아이콘 | 9.8 | 33.9 |
| 모두 보이는 아이콘 | 6.6 | 50.1 |
| 클러스터 | 0.3 | 0.3 |
| 60도로 기울여 본 건물 | 10.4 | 12.8 |

건물과 라벨이 모두 있는 서울을 75도로 기울이면 3024x1800 픽셀에 약 23ms가 걸립니다. 창에서는 움직이는 동안 한 장이
13ms를 넘으면 해상도를 낮추고, 멈추면 원래 해상도로 다시 그립니다.

</details>

## 어디까지 되나

기준은 MapLibre 스타일 스펙 27.7과 MapLibre GL JS 6.23.1입니다. 레이어 종류와 표현식은 전부 되고, 앱이 직접 그리는
커스텀 레이어도 됩니다. 소스는 벡터 타일(MVT, MapLibre Tiles), 래스터, 고도, GeoJSON(클러스터 포함), 이미지,
비디오, 캔버스를 지원합니다. 지형, 지구본, 하늘과 안개, 지붕 모양과 그림자, 세로쓰기도 됩니다.

글자는 모든 문자를 다룹니다. 아랍어, 데바나가리, 크메르, 미얀마 문자처럼 글자가 이어지거나 자리를 바꾸거나 합쳐지는
문자는 글꼴의 규칙대로 조합하고, 오른쪽에서 왼쪽으로 쓰는 글도 됩니다. 글꼴은 글리프 서버(PBF), 스타일이 지정한 글꼴
파일(TrueType, OpenType, WOFF, WOFF 2), 컴퓨터에 있는 글꼴 순으로 찾습니다. 웹 페이지와 휴대폰에서는 한글, 한자,
가나와 음절로 모아 쓰는 문자를 그곳에 있는 글꼴로 그립니다. 서버에서 받으면 한 글자를 쓰려고 256자를 내려받게
되기 때문입니다.

잘못된 스타일도 그릴 수 있는 만큼은 그리고, 빠진 것은 `Engine.notes`에 알려 줍니다. 아예 거부해야 하면 `--strict`를
켜면 됩니다. 스펙에 비추어 틀린 것을 모두 위치와 함께 알려 줍니다. 웹 페이지, Blood, C, Python, Go에도 같은 옵션이
있습니다.

안 되는 것:

- 창에서, 그리고 창 없이 만드는 그림에서 WebM의 VP8이 아닌 비디오와 비디오의 소리. 웹 페이지와 휴대폰에서는 브라우저나
  시스템이 재생하므로 그쪽이 아는 형식이면 다 됩니다.
- 창 없이 만드는 그림의 GPU 사용. 웹 페이지와 앱, 창에서는 스타일의 모든 것을 GPU로 그리고, PNG는 CPU로만 그립니다.

### 공식 테스트와 비교

MapLibre GL JS의 렌더 테스트를 그대로 그려 정답 그림과 비교합니다. 정답의 같은 자리와 바로 옆 픽셀 어디에도 없는
색이면 틀린 픽셀로 칩니다. 테스트 1,869개 중 틀린 픽셀이 아래와 같은 것의 수입니다.

| | 없음 | 0.2% 이하 | 1% 이하 | 5% 이하 |
|---|--:|--:|--:|--:|
| CPU | 1179 (63.1%) | 1525 (81.6%) | 1760 (94.2%) | 1848 (98.9%) |
| GPU(크롬, 가장자리를 다듬지 않고) | 1375 | 1685 | 1794 | 1852 |

네트워크가 필요하거나 정답 그림이 없는 4개는 건너뜁니다. 표현식 테스트는 645개 중 638개가 일치합니다. 나머지 7개는
0이어야 할 거리가 기준 쪽에서 1~2mm로 나오는 경우입니다.

거의 맞는 그림은 대부분 가장자리를 부드럽게 하는 방식이 다릅니다. 크게 다른 것 중에는 일부러 다르게 한 것도 있습니다.
MapLibre는 타일 경계에서 점선을 새로 시작하지만 여기서는 이어서 그리고, 반투명한 선은 자기와 겹치는 곳에서 진해지지
않습니다.

## 프로그램에서 더 쓰기

실행 중에 소스, 레이어, 필터, 속성, 조명, 하늘, 지형을 바꾸고 화면의 피처를 조회할 수 있습니다. 네트워크 없이
코드만으로 지도를 만드는 예제가 [`programs/demo`](programs/demo/src/main.blood)에 있습니다.

## 웹 페이지와 앱에서 쓰기

[`programs/embed`](programs/embed)는 같은 지도를 다른 언어에서 부를 수 있게 만든 라이브러리이고, 웹, iOS,
안드로이드용 뷰가 함께 있습니다. 그리기는 별도 스레드에서 하고, 새 그림이 나올 때까지는 마지막 그림을 옮기고
돌리고 기울여서 손가락을 따라갑니다. 그러면 건물이 휘어 보이는 곳에서는, 새 그림이 빨리 나오는 한 그대로 둡니다.
웹에서는 WebGL 2로, 앱에서는 OpenGL ES 3으로 GPU를 쓰고(안드로이드는 10부터), GPU가 없으면 스레드 여러 개가 나눠 그립니다.
웹 서버에 특별한 헤더를 설정할 필요는 없습니다.

버튼이나 말풍선처럼 페이지와 앱에서 만든 요소도 `pin`으로 지도 위에 세울 수 있습니다. 지도와 함께 움직이고, 그 자리가
지구본이나 산 뒤로 넘어가면 보이지 않습니다.

```js
map.pin(element, [126.977, 37.5796])
```

Swift와 Java에서 쓰는 법은 [`BloodMapView.swift`](programs/embed/ios/BloodMapView.swift)와
[`BloodMapView.java`](programs/embed/android/java/org/bloodmap/BloodMapView.java) 맨 위에 있습니다.
웹과 마찬가지로 `jumpTo`/`easeTo`로 지도를 옮기고, 먼 곳은 `flyTo`로 날아가고, `fitBounds`(Swift는 `fit`)로 한 지역을 화면에
꽉 차게 보여 줍니다. 줌, 기울기, 지역을 제한할 수도 있습니다. 스타일과 아이콘은 `change`/`setStyle`/`addImage`로 바꿉니다.
스타일의 비디오는 `video`로 다루고, 캔버스에는 `show`로 그림을 올립니다.
`featuresAt`/`featuresIn`(Swift는 `features(at:)`/`features(in:)`)은 화면의 한 점이나 영역에 그려진 것을 GeoJSON으로 돌려줍니다.
키가 필요한 서버에는 `request`(Swift는 `prepare`, Java는 `setPrepare`)로 헤더를 붙일 수 있습니다. 앱에 넣어 둔 스타일
파일도 됩니다.

```sh
programs/embed/web/build.sh                       # 웹 페이지의 WebAssembly. LLVM의 wasm-ld가 필요합니다
python3 -m http.server -d programs/embed/web      # http://localhost:8000 을 엽니다

programs/embed/ios/build.sh                       # 아이폰 시뮬레이터용 앱. Xcode가 필요합니다
programs/embed/android/build.sh                   # APK. 안드로이드 SDK와 NDK가 필요합니다
```

## 기여

버그 신고, 수정, 새 기능 모두 환영합니다. 이슈와 PR은 한국어로 써도 됩니다.

- **AI로 만든 기여도 받습니다.** 대신 보낸 사람이 직접 읽고 이해했어야 하고, 질문에 답할 수 있어야 합니다. 어떤 AI를 썼는지도
  적어 주세요. 적었다고 불리해지지 않습니다.
- **실제로 해 본 것만 적습니다.** 테스트 결과와 수치는 직접 돌려서 나온 것이어야 합니다. 못 해 본 것과 안 되는 것은 그렇다고
  씁니다.
- **다른 렌더러의 코드를 옮겨 오지 않습니다.** MapLibre도 마찬가지입니다. 명세, 테스트, 화면에 나온 결과만 보고 만듭니다.
- **보안은 가장 엄격하게 봅니다.** 남이 만든 파일을 읽는 코드, C 코드, 네트워크, 빌드와 배포를 건드리는 변경은 작아도 한 줄씩
  읽습니다. 그런 변경은 따로 보내 주세요. 취약점은 이슈에 쓰지 말고 [비공개로 알려 주세요](SECURITY.md).

자세한 규칙은 [CONTRIBUTING.md](CONTRIBUTING.md)(영어)에 있습니다.

## 데이터와 라이선스

기본 스타일은 OpenFreeMap에서 옵니다. © [OpenMapTiles](https://openmaptiles.org), 데이터는
[OpenStreetMap](https://www.openstreetmap.org/copyright)입니다. 쓰는 스타일의 저작자 표시를 지도에 함께 보여
주세요. 지형 그림의 고도 데이터는 [Mapterhorn](https://mapterhorn.com/attribution)에서 왔습니다.

코드는 [MIT](LICENSE) 라이선스입니다. 다른 곳에서 온 것은 [THIRD-PARTY.md](THIRD-PARTY.md)에 있습니다. MapLibre와는 관련이 없는 프로젝트입니다.
