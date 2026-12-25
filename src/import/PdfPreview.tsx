import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import type { PdfPage, SongNote } from '../contracts';
import { Button, useTheme } from '../design';
import type { PickedDocument } from '../runtime/documents';
import { diagnostic } from '../runtime/errors';
import { Caption, ErrorNotice, ui } from '../screens/ui';

interface PreviewProps {
  document: PickedDocument; page: number; region?: SongNote['region'];
}

export function PdfPreview(props: PreviewProps) {
  return <RenderedPage key={`${props.document.id}:${props.page}`} {...props} />;
}

function RenderedPage({ document, page, region }: PreviewProps) {
  const { colors } = useTheme();
  const [image, setImage] = useState<PdfPage>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [manual, setCrop] = useState<{ x: number; y: number; region?: SongNote['region'] }>();
  const [width, setWidth] = useState(0);
  useEffect(() => {
    let live = true;
    void document.preview(page).then(result => {
      if (live) setImage(result);
    }, cause => {
      if (!live) return;
      diagnostic('PDF preview', cause);
      setFailed(true);
    });
    return () => { live = false; };
  }, [document, page, retry]);
  if (failed) {
    return (
      <View style={ui.group}>
        <ErrorNotice error="Could not preview this page. Check the PDF or use an exported MusicXML file." />
        <Button label="Retry preview" onPress={() => {
          setFailed(false);
          setImage(undefined);
          setCrop(undefined);
          setRetry(n => n + 1);
        }} variant="secondary" />
      </View>
    );
  }
  if (!image || image.page !== page) return <ActivityIndicator accessibilityLabel="Rendering page" color={colors.teal} />;
  const height = width * image.height / image.width;
  const crop = manual?.region === region ? manual : undefined;
  const focus = crop ?? (region && { x: region.x + region.width / 2, y: region.y + region.height / 2 });
  const offset = (value: number) => Math.min(2, Math.max(0, value * 3 - 0.5));
  return (
    <View style={ui.group}>
      <Caption>Original · page {page} of {document.pages}. Tap the print to magnify a passage.</Caption>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`Original page ${page}, magnify`}
        onLayout={e => setWidth(e.nativeEvent.layout.width)}
        style={{ aspectRatio: image.width / image.height, width: '100%', overflow: 'hidden', borderRadius: 8 }}
        onPress={e => {
          if (width && height) setCrop({ x: e.nativeEvent.locationX / width, y: e.nativeEvent.locationY / height, region });
        }}>
        <Image pointerEvents="none" source={{ uri: image.uri }} resizeMode="contain" onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%' }} />
      </Pressable>
      {focus && width > 0 && (
        <View style={{ height, overflow: 'hidden', borderRadius: 8 }}>
          <Image source={{ uri: image.uri }} resizeMode="contain" style={{
            position: 'absolute', width: 3 * width, height: 3 * height,
            left: -width * offset(focus.x), top: -height * offset(focus.y),
          }} />
          {region && !crop && <View testID="source-notehead" pointerEvents="none" style={{
            position: 'absolute', borderColor: colors.teal, borderWidth: 2, borderRadius: 4,
            left: width * (3 * region.x - offset(focus.x)) - 3, top: height * (3 * region.y - offset(focus.y)) - 3,
            width: 3 * width * region.width + 6, height: 3 * height * region.height + 6,
          }} />}
        </View>
      )}
      {crop && <Button label="Reset magnifier" variant="ghost" onPress={() => setCrop(undefined)} />}
    </View>
  );
}
