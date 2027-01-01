# 효과음 출처

이 폴더의 MP3는 아래 녹음을 자르고 다듬어 만들었다. 모두 CC0(권리 포기)이므로 상업적으로 쓸 수 있고 표기 의무도 없다.
라이선스는 2027-01-01에 각 원본 페이지에서 확인했다.

| 소리 | 원본 | 만든 사람 | 원본 파일 |
| --- | --- | --- | --- |
| 총 발사음, 로켓 발사음과 폭발음의 일부 | [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) | Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney | Prepared SFX Library.7z |
| 폭발음 | [25 CC0 bang / firework SFX](https://opengameart.org/content/25-cc0-bang-firework-sfx) | rubberduck | 25-CC0-bang-sfx.zip |
| 근접 공격, 던지기 | [Swish - bamboo stick weapon swhoshes](https://opengameart.org/content/swish-bamboo-stick-weapon-swhoshes) | qubodup | swoshes.7z |
| 명중, 처치, 피격 | [37 hits/punches](https://opengameart.org/content/37-hitspunches) | Independent.nu | independent_nu_ljudbank-hits_and_punches.7z |
| 권총 장전 | [Handgun Reload Sound Effect](https://opengameart.org/content/handgun-reload-sound-effect) | zer0_sol | reload.wav |
| 산탄총 장전 | [Shotgun Reload Sound Effects](https://opengameart.org/content/shotgun-reload-sound-effects) | zer0_sol | shotgunsounds.zip |
| 소총 장전(에어소프트건) | [Gun reload sounds](https://opengameart.org/content/gun-reload-sounds) | SpringySpringo | assaultriflereload1_0.wav |
| 볼트와 금속 조작음 | [Equipment Clicks III](https://opengameart.org/content/equipment-clicks-iii) | LFA | equipment_clicks3.wav |

## 무기와 녹음된 총

| 게임 무기 | 실제로 녹음된 총 |
| --- | --- |
| 돌격소총 | AK-47 |
| 권총 | 1911 (.45) |
| 기관단총 | PPSh |
| 산탄총 | Benelli Nova (12게이지) |
| 저격총 | Mosin Nagant |

실제 수류탄이나 로켓을 녹음한 CC0 음원은 찾지 못했다. 폭발음은 폭죽과 산탄총 녹음을 느리게 늦추고 합성한 저음을 더한 것이고,
로켓 발사음은 산탄총 녹음에 합성한 바람 소리를 더한 것이다.

## 다시 만들기

원본을 한 폴더에 모아 풀고 `python3 -I tools/build-sounds.py <그 폴더> src/client/audio/samples`를 실행한다.
소리별 음량은 `src/client/audio/cues.ts`에 있다.
