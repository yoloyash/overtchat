import { WebView as NativeWebView } from "react-native-webview";

// react-native-webview 14.0.1 declares `WebView<P = undefined>`, and
// `WebViewProps & undefined` is `never`: a ref no longer type-checks and props
// are not checked against the library's own list. Naming the parameter brings
// both back. Import the library directly again once its default is an object
// type.
export const WebView = NativeWebView<object>;
export type WebView = NativeWebView<object>;
