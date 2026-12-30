import {useTherapy} from '../model/useTherapy'
import {DashboardLayout,type DashboardProps} from './Dashboard'
export function DemoDashboard(props:DashboardProps){
 const therapy=useTherapy()
 return <DashboardLayout {...props} therapy={therapy}/>
}