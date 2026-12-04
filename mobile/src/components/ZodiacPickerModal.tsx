import React from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { C } from "../theme/colors";
import { ZODIAC_CATALOG } from "../theme/zodiacMeta";

export function ZodiacPickerModal({
  visible,
  selectedSign,
  title = "Select Zodiac Sign",
  closeLabel = "Close",
  onSelect,
  onClose,
}: {
  visible: boolean;
  selectedSign?: string | null;
  title?: string;
  closeLabel?: string;
  onSelect: (signName: string) => void;
  onClose: () => void;
}) {
  const normalizedSelected = (selectedSign || "").toLowerCase();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(6, 5, 14, 0.84)",
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 400,
            maxHeight: "82%",
            borderRadius: 24,
            borderWidth: 1,
            borderColor: C.borderGold,
            backgroundColor: "#131629",
            padding: 20,
            gap: 14,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text
              style={{
                color: C.text,
                fontSize: 20,
                fontFamily: "CormorantGaramond_700Bold",
              }}
            >
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={closeLabel}
              onPress={onClose}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 12,
                backgroundColor: "rgba(255, 255, 255, 0.08)",
              }}
            >
              <Text style={{ color: C.secondary, fontSize: 12, fontWeight: "600" }}>
                ✕
              </Text>
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 10,
              justifyContent: "space-between",
            }}
          >
            {ZODIAC_CATALOG.map((z) => {
              const active = z.name.toLowerCase() === normalizedSelected;
              return (
                <Pressable
                  key={z.id}
                  accessibilityRole="button"
                  accessibilityLabel={z.name}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    onSelect(z.name);
                    onClose();
                  }}
                  style={{
                    width: "30.5%",
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: active ? C.gold : C.border,
                    backgroundColor: active
                      ? C.glassGold
                      : "rgba(255, 255, 255, 0.04)",
                    paddingVertical: 12,
                    paddingHorizontal: 6,
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <Text style={{ fontSize: 22 }}>{z.glyph}</Text>
                  <Text
                    style={{
                      color: active ? C.gold : C.text,
                      fontSize: 12.5,
                      fontWeight: "700",
                    }}
                  >
                    {z.name}
                  </Text>
                  <Text style={{ color: C.muted, fontSize: 10 }}>
                    {z.element}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
