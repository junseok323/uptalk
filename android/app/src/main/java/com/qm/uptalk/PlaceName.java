package com.qm.uptalk;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** 주소 글자에서 위젯에 보일 동네 이름을 뽑는다: "대한민국 인천광역시 서구 가좌동 1-2" → "인천 서해구 가좌동" */
final class PlaceName {
    private PlaceName() {}

    /** 2026-07-01 인천 서구가 서해구와 검단구로 나뉨. 지도가 아직 옛 이름을 줄 때 바꿔 준다 */
    private static final List<String> GEOMDAN = Arrays.asList("마전동", "금곡동", "오류동", "왕길동", "당하동", "원당동", "대곡동", "불로동",
        "검단동", "불로대곡동", "오류왕길동", "아라동");

    /** lines: 같은 위치의 주소 후보들. 동·읍·면까지 있는 것을 먼저 쓰고, 없으면 시·군·구까지만. 못 찾으면 빈 글자 */
    static String of(List<String> lines) {
        String fallback = "";
        for (String line : lines) {
            if (line == null) continue;
            String[] t = line.replace(",", " ").trim().split("\\s+");
            int i = 0;
            while (i < t.length && !t[i].matches("[가-힣]+(특별시|광역시|특별자치시|특별자치도|도)|서울시?|세종시?")) i++;
            if (i == t.length) continue;
            List<String> out = new ArrayList<>();
            out.add(region(t[i++]));
            while (i < t.length && t[i].matches("[가-힣]+[시군구]")) out.add(t[i++]);
            String dong = i < t.length && t[i].matches("[가-힣][가-힣0-9·.]*(동|읍|면|가)") ? t[i] : "";
            if (out.get(0).equals("인천") && out.size() > 1 && out.get(1).equals("서구") && !dong.isEmpty())
                out.set(1, GEOMDAN.contains(dong.replaceAll("제?\\d+동$", "동")) ? "검단구" : "서해구");
            if (!dong.isEmpty() && (out.size() > 1 || out.get(0).equals("세종"))) { // "인천광역시 연희동"처럼 구가 빠진 줄은 건너뛴다
                out.add(dong);
                if (out.size() > 3) out.remove(0); // 성남시 분당구 정자동
                return String.join(" ", out);
            }
            if (fallback.isEmpty() && out.size() > 1) fallback = String.join(" ", out);
        }
        return fallback;
    }

    private static String region(String s) {
        switch (s) {
            case "충청북도": return "충북";
            case "충청남도": return "충남";
            case "전라남도": return "전남";
            case "전라북도": case "전북특별자치도": return "전북";
            case "경상북도": return "경북";
            case "경상남도": return "경남";
            default: return s.replaceAll("(특별시|광역시|특별자치시|특별자치도|시|도)$", "");
        }
    }

    /** 좁은 위젯용: 맨 끝 동네 이름만 */
    static String shortOf(String place) { return place.substring(place.lastIndexOf(' ') + 1); }
}
