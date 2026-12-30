import { ZoomIn } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Image, View, useWindowDimensions } from 'react-native';
import type { PdfPage, SongNote } from '../contracts';
import { AppText, Button, Card, PressTarget, Reveal, useTheme } from '../design';
import type { PickedDocument } from '../runtime/documents';
import { diagnostic } from '../runtime/errors';
import { ErrorNotice, ui } from '../screens/ui';
import { Processing } from './ImportProgress';

interface PreviewProps {
  document: PickedDocument; page: number; region?: SongNote['region'];
}

export function PdfPreview(props: PreviewProps) {
  return <RenderedPage key={`${props.document.id}:${props.page}`} {...props} />;
}

function RenderedPage({ document, page, region }: PreviewProps) {
  const { colors, radii } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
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
  if (!image || image.page !== page) {
    return <Card accessibilityLabel="Rendering page"><Processing stage={`Rendering page ${page} of ${document.pages}…`} /></Card>;
  }
  const height = width * image.height / image.width;
  const aspectRatio = image.width / image.height;
  const crop = manual?.region === region ? manual : undefined;
  const focus = crop ?? (region && { x: region.x + region.width / 2, y: region.y + region.height / 2 });
  const offset = (value: number) => Math.min(2, Math.max(0, value * 3 - 0.5));
  return (
    <Reveal style={ui.group}>
      <View style={ui.row}>
        <AppText style={ui.grow} variant="label">Original · page {page} of {document.pages}</AppText>
        <ZoomIn size={18} color={colors.primary} />
        <AppText variant="caption" color={colors.primarySoft} style={{ flexShrink: 1 }}>Tap to magnify</AppText>
      </View>
      <PressTarget accessibilityRole="imagebutton" accessibilityLabel={`Original page ${page}, magnify`}
        accessibilityHint="Choose a passage for a three-times magnified view below the page."
        onLayout={e => setWidth(e.nativeEvent.layout.width)}
        style={{
          aspectRatio, width: '100%', maxWidth: Math.max(224, windowHeight * 0.62 * aspectRatio),
          alignSelf: 'center', borderRadius: radii.sm,
        }}
        onPress={e => {
          if (width && height) setCrop({ x: e.nativeEvent.locationX / width, y: e.nativeEvent.locationY / height, region });
        }}>
        <Image accessible={false} pointerEvents="none" source={{ uri: image.uri }} resizeMode="contain" onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%' }} />
        {focus && <View pointerEvents="none" style={{
          position: 'absolute', left: offset(focus.x) * width / 3, top: offset(focus.y) * height / 3,
          width: width / 3, height: height / 3, borderColor: colors.bg, borderWidth: 1,
          backgroundColor: `${colors.blue}28`,
        }} />}
      </PressTarget>
      {focus && width > 0 && (
        <>
          <AppText variant="meta" color={colors.blue}>
            {crop ? '3× detail · selected passage' : '3× detail · reported notehead'}
          </AppText>
          <View style={{ width, height, alignSelf: 'center', overflow: 'hidden', borderRadius: radii.sm }}>
            <Image accessible={false} source={{ uri: image.uri }} resizeMode="contain" style={{
              position: 'absolute', width: 3 * width, height: 3 * height,
              left: -width * offset(focus.x), top: -height * offset(focus.y),
            }} />
            {region && !crop && <View testID="source-notehead" pointerEvents="none" style={{
              position: 'absolute', borderColor: colors.primary, borderWidth: 2, borderRadius: 4,
              outlineColor: colors.bg, outlineWidth: 1,
              left: width * (3 * region.x - offset(focus.x)) - 3, top: height * (3 * region.y - offset(focus.y)) - 3,
              width: 3 * width * region.width + 6, height: 3 * height * region.height + 6,
            }} />}
          </View>
        </>
      )}
      {crop && <Button label="Reset magnifier" variant="ghost" onPress={() => setCrop(undefined)} />}
    </Reveal>
  );
}
